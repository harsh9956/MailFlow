const express = require('express');
const cors = require('cors');
const path = require('path');
const nodemailer = require('nodemailer');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Store active mail-sending tasks
const activeTasks = new Map();

/**
 * Utility function to sleep/delay
 */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Validate email address format
 */
const isValidEmail = (email) => {
  const re = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  return re.test(String(email).toLowerCase());
};

/**
 * Personalize template text by replacing {Name} and {Email} placeholders
 */
const personalizeText = (template, recipient) => {
  if (!template) return '';
  return template
    .replace(/{Name}/g, recipient.name || '')
    .replace(/{Email}/g, recipient.email || '');
};

/**
 * POST /api/send-emails
 * Starts a new email campaign task and returns a taskId
 */
app.post('/api/send-emails', async (req, res) => {
  const { recipients, subjectTemplate, bodyTemplate, smtpConfig } = req.body;

  if (!recipients || !Array.isArray(recipients) || recipients.length === 0) {
    return res.status(400).json({ error: 'Recipients list is empty or invalid.' });
  }
  if (!subjectTemplate || !bodyTemplate) {
    return res.status(400).json({ error: 'Subject or Message template is missing.' });
  }
  if (!smtpConfig) {
    return res.status(400).json({ error: 'SMTP configuration is missing.' });
  }

  const isSimulation = !!smtpConfig.simulation;

  // If not simulation, quickly verify SMTP configuration before starting task
  let transporter = null;
  if (!isSimulation) {
    try {
      transporter = nodemailer.createTransport({
        host: smtpConfig.host,
        port: parseInt(smtpConfig.port),
        secure: smtpConfig.secure === true || smtpConfig.secure === 'true',
        auth: {
          user: smtpConfig.user,
          pass: smtpConfig.pass
        },
        // add connection timeout
        connectionTimeout: 8000,
        greetingTimeout: 5000
      });
      // Test the transport configuration
      await transporter.verify();
    } catch (err) {
      console.error('SMTP Connection Verification Failed:', err);
      return res.status(400).json({
        error: `Failed to connect to SMTP server: ${err.message}. Please check your credentials and configuration.`
      });
    }
  }

  // Create task ID
  const taskId = Math.random().toString(36).substring(2, 11);
  const taskState = {
    taskId,
    recipients,
    subjectTemplate,
    bodyTemplate,
    smtpConfig,
    isSimulation,
    transporter,
    status: 'pending',
    sentCount: 0,
    failedCount: 0,
    totalCount: recipients.length,
    currentIndex: 0,
    clients: [], // SSE response handles
    aborted: false,
    logs: []
  };

  activeTasks.set(taskId, taskState);

  // Start sending in background
  runEmailTask(taskId);

  res.status(202).json({
    message: 'Email sending task initialized.',
    taskId,
    total: recipients.length
  });
});

/**
 * GET /api/send-progress/:taskId
 * SSE Endpoint for tracking task execution progress
 */
app.get('/api/send-progress/:taskId', (req, res) => {
  const { taskId } = req.params;
  const task = activeTasks.get(taskId);

  if (!task) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Task not found or already completed.' }));
    return;
  }

  // Set headers for Server-Sent Events
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no' // bypass proxy buffering
  });

  // Client connection established
  const clientObj = { res };
  task.clients.push(clientObj);

  // Send initial task status
  sendSSEEvent(res, 'status', {
    status: task.status,
    sentCount: task.sentCount,
    failedCount: task.failedCount,
    totalCount: task.totalCount,
    currentIndex: task.currentIndex,
    logs: task.logs
  });

  // If already finished/aborted, send the termination event immediately
  if (task.status === 'completed' || task.status === 'aborted' || task.status === 'error') {
    sendSSEEvent(res, 'done', { status: task.status });
    res.end();
  }

  // Handle client disconnection
  req.on('close', () => {
    task.clients = task.clients.filter(c => c.res !== res);
  });
});

/**
 * POST /api/send-emails/:taskId/abort
 * Abort/Cancel a running task
 */
app.post('/api/send-emails/:taskId/abort', (req, res) => {
  const { taskId } = req.params;
  const task = activeTasks.get(taskId);

  if (!task) {
    return res.status(404).json({ error: 'Task not found.' });
  }

  if (task.status !== 'pending' && task.status !== 'running') {
    return res.status(400).json({ error: `Task cannot be aborted because it is already in ${task.status} status.` });
  }

  task.aborted = true;
  task.status = 'aborted';

  const logMessage = `Sending campaign aborted by user.`;
  task.logs.push({ type: 'warning', text: logMessage, timestamp: new Date().toISOString() });

  // Notify clients
  broadcastTaskEvent(task, 'aborted', {
    sentCount: task.sentCount,
    failedCount: task.failedCount,
    totalCount: task.totalCount,
    message: logMessage
  });

  // Close SSE connections
  task.clients.forEach(client => client.res.end());
  task.clients = [];

  res.json({ message: 'Task aborting requested.' });
});

/**
 * Background runner that executes the mail send loop
 */
async function runEmailTask(taskId) {
  const task = activeTasks.get(taskId);
  if (!task) return;

  task.status = 'running';
  const startLog = `Starting email campaign in ${task.isSimulation ? 'SIMULATION' : 'PRODUCTION'} mode for ${task.totalCount} recipients.`;
  task.logs.push({ type: 'info', text: startLog, timestamp: new Date().toISOString() });

  broadcastTaskEvent(task, 'status', {
    status: 'running',
    sentCount: 0,
    failedCount: 0,
    totalCount: task.totalCount,
    currentIndex: 0
  });

  const fromString = task.isSimulation
    ? `"${task.smtpConfig.fromName || 'System'}" <${task.smtpConfig.fromEmail || 'simulation@test.local'}>`
    : `"${task.smtpConfig.fromName}" <${task.smtpConfig.fromEmail}>`;

  for (let i = 0; i < task.recipients.length; i++) {
    // Check if task was aborted in the meantime
    if (task.aborted) {
      break;
    }

    task.currentIndex = i;
    const recipient = task.recipients[i];
    
    // Perform robust server-side email validation
    if (!recipient.email || !isValidEmail(recipient.email)) {
      task.failedCount++;
      const errMsg = `Skipped: Invalid email format for recipient "${recipient.name || 'Unknown'}" (${recipient.email || 'N/A'}).`;
      task.logs.push({ type: 'error', text: errMsg, timestamp: new Date().toISOString() });
      
      broadcastTaskEvent(task, 'progress', {
        index: i,
        recipient,
        status: 'failed',
        message: errMsg,
        sentCount: task.sentCount,
        failedCount: task.failedCount
      });
      continue;
    }

    const personalizedSubject = personalizeText(task.subjectTemplate, recipient);
    const personalizedBody = personalizeText(task.bodyTemplate, recipient);

    const logSending = `Sending to ${recipient.name} <${recipient.email}>...`;
    broadcastTaskEvent(task, 'progress', {
      index: i,
      recipient,
      status: 'sending',
      message: logSending,
      sentCount: task.sentCount,
      failedCount: task.failedCount
    });

    try {
      if (task.isSimulation) {
        // Simulate SMTP send delay
        await sleep(600 + Math.random() * 400); // 600 - 1000ms delay
        
        task.sentCount++;
        const successMsg = `[Simulated] Email sent successfully to ${recipient.name} <${recipient.email}>.`;
        task.logs.push({ type: 'success', text: successMsg, timestamp: new Date().toISOString() });
        
        broadcastTaskEvent(task, 'progress', {
          index: i,
          recipient,
          status: 'sent',
          message: successMsg,
          sentCount: task.sentCount,
          failedCount: task.failedCount
        });
      } else {
        // Real SMTP Send
        const mailOptions = {
          from: fromString,
          to: recipient.email,
          subject: personalizedSubject,
          text: personalizedBody, // text version
          // If you wanted to support simple HTML version, you could also set HTML here. 
          // We will support plain text for standard templates but we can replace double newlines with paragraphs for HTML if needed.
          // For safety and compatibility, standard text is best.
        };

        // Send email
        await task.transporter.sendMail(mailOptions);

        task.sentCount++;
        const successMsg = `Email sent successfully to ${recipient.name} <${recipient.email}>.`;
        task.logs.push({ type: 'success', text: successMsg, timestamp: new Date().toISOString() });

        broadcastTaskEvent(task, 'progress', {
          index: i,
          recipient,
          status: 'sent',
          message: successMsg,
          sentCount: task.sentCount,
          failedCount: task.failedCount
        });

        // Small delay (500ms) between actual emails to avoid SMTP flooding/throttling
        if (i < task.recipients.length - 1) {
          await sleep(500);
        }
      }
    } catch (err) {
      console.error(`Error sending email to ${recipient.email}:`, err);
      task.failedCount++;
      const errMsg = `Failed to send to ${recipient.name} <${recipient.email}>: ${err.message}`;
      task.logs.push({ type: 'error', text: errMsg, timestamp: new Date().toISOString() });

      broadcastTaskEvent(task, 'progress', {
        index: i,
        recipient,
        status: 'failed',
        message: errMsg,
        sentCount: task.sentCount,
        failedCount: task.failedCount
      });
    }
  }

  // Update status after completion
  if (!task.aborted) {
    task.status = 'completed';
    const completionMsg = `Email campaign finished. Successfully sent: ${task.sentCount}, Failed: ${task.failedCount}.`;
    task.logs.push({ type: 'info', text: completionMsg, timestamp: new Date().toISOString() });

    broadcastTaskEvent(task, 'done', {
      status: 'completed',
      sentCount: task.sentCount,
      failedCount: task.failedCount,
      totalCount: task.totalCount,
      message: completionMsg
    });
  }

  // Clean up references to prevent memory leak, but keep task in Map for 5 minutes 
  // so the UI can retrieve logs / final status if it reconnects
  setTimeout(() => {
    activeTasks.delete(taskId);
  }, 5 * 60 * 1000);
}

/**
 * Utility to broadcast SSE events to all connected clients for a task
 */
function broadcastTaskEvent(task, eventName, data) {
  task.clients.forEach(client => {
    try {
      sendSSEEvent(client.res, eventName, data);
      
      // If done, close connection
      if (eventName === 'done' || eventName === 'aborted') {
        client.res.end();
      }
    } catch (err) {
      console.error('Error broadcasting SSE event:', err);
    }
  });

  if (eventName === 'done' || eventName === 'aborted') {
    task.clients = [];
  }
}

/**
 * SSE helper to send formatted events
 */
function sendSSEEvent(res, event, data) {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
  if (typeof res.flush === 'function') {
    res.flush(); // Flush compression middleware if used
  }
}

// Start server
app.listen(PORT, () => {
  console.log(`==================================================`);
  console.log(` Personalized Email Solution server running!`);
  console.log(` Server URL: http://localhost:${PORT}`);
  console.log(` Mode: Development`);
  console.log(`==================================================`);
});
