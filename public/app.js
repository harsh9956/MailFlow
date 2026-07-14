// Global State
let recipients = [];
let selectedRecipientIndex = 0;
let activeTaskId = null;
let eventSource = null;

// DOM Elements
const csvDropZone = document.getElementById('csv-drop-zone');
const csvFileInput = document.getElementById('csv-file-input');
const fileDetailsContainer = document.getElementById('file-details-container');
const selectedFileName = document.getElementById('selected-file-name');
const selectedFileSize = document.getElementById('selected-file-size');
const btnRemoveCsv = document.getElementById('btn-remove-csv');
const btnDownloadSample = document.getElementById('btn-download-sample');

const templateSubject = document.getElementById('template-subject');
const templateBody = document.getElementById('template-body');
const tagBadges = document.querySelectorAll('.badge-tag');

const cardSmtp = document.getElementById('card-smtp');
const smtpToggleHeader = document.getElementById('smtp-toggle-header');
const smtpSimulation = document.getElementById('smtp-simulation');
const smtpFieldsGrid = document.getElementById('smtp-fields-grid');
const smtpInputs = smtpFieldsGrid.querySelectorAll('input');
const smtpTestActions = document.getElementById('smtp-test-actions');
const btnTestSmtp = document.getElementById('btn-test-smtp');
const smtpTestStatus = document.getElementById('smtp-test-status');

const recipientCount = document.getElementById('recipient-count');
const recipientSearch = document.getElementById('recipient-search');
const tableEmptyState = document.getElementById('table-empty-state');
const tableContainer = document.getElementById('table-container');
const tableFooter = document.getElementById('table-footer');
const recipientTableBody = document.getElementById('recipient-table-body');
const validationSummary = document.getElementById('validation-summary');

const previewTargetBadge = document.getElementById('preview-target-badge');
const previewToValue = document.getElementById('preview-to-value');
const previewSubjectValue = document.getElementById('preview-subject-value');
const previewBodyValue = document.getElementById('preview-body-value');

const btnSendEmails = document.getElementById('btn-send-emails');

const progressOverlay = document.getElementById('progress-overlay');
const campaignStatusSubtitle = document.getElementById('campaign-status-subtitle');
const btnCloseProgressModal = document.getElementById('btn-close-progress-modal');
const countSent = document.getElementById('count-sent');
const countFailed = document.getElementById('count-failed');
const countTotal = document.getElementById('count-total');
const progressBarFill = document.getElementById('progress-bar-fill');
const progressPercentageText = document.getElementById('progress-percentage-text');
const terminalBody = document.getElementById('terminal-body');
const btnClearLogs = document.getElementById('btn-clear-logs');
const btnAbortCampaign = document.getElementById('btn-abort-campaign');
const btnDoneCampaign = document.getElementById('btn-done-campaign');

// Initialize
document.addEventListener('DOMContentLoaded', () => {
  setupEventListeners();
  loadSmtpSettings();
  updateSimulationUIState();
  updateLivePreview();
});

function setupEventListeners() {
  // Drag and Drop CSV
  csvDropZone.addEventListener('click', () => csvFileInput.click());
  csvDropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    csvDropZone.classList.add('dragover');
  });
  csvDropZone.addEventListener('dragleave', () => {
    csvDropZone.classList.remove('dragover');
  });
  csvDropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    csvDropZone.classList.remove('dragover');
    if (e.dataTransfer.files.length > 0) {
      handleCsvFile(e.dataTransfer.files[0]);
    }
  });
  csvFileInput.addEventListener('change', (e) => {
    if (e.target.files.length > 0) {
      handleCsvFile(e.target.files[0]);
    }
  });

  btnRemoveCsv.addEventListener('click', removeCsvFile);
  btnDownloadSample.addEventListener('click', downloadSampleCsv);

  // Template Editing Live Preview
  templateSubject.addEventListener('input', updateLivePreview);
  templateBody.addEventListener('input', updateLivePreview);

  // Tag Badge Click Helpers
  tagBadges.forEach(badge => {
    badge.addEventListener('click', () => {
      const tag = badge.getAttribute('data-tag');
      insertTagIntoBody(tag);
    });
  });

  // SMTP Collapsible Panel
  smtpToggleHeader.addEventListener('click', () => {
    cardSmtp.classList.toggle('collapsed');
  });

  // SMTP Simulation Toggle
  smtpSimulation.addEventListener('change', () => {
    updateSimulationUIState();
    saveSmtpSettings();
  });

  // Save non-sensitive SMTP settings on change
  smtpInputs.forEach(input => {
    input.addEventListener('change', saveSmtpSettings);
  });

  // Test SMTP connection
  btnTestSmtp.addEventListener('click', testSmtpConnection);

  // Table Search Filter
  recipientSearch.addEventListener('input', filterRecipientsTable);

  // Send campaign trigger
  btnSendEmails.addEventListener('click', startEmailCampaign);

  // Progress modal actions
  btnAbortCampaign.addEventListener('click', abortCampaign);
  btnDoneCampaign.addEventListener('click', closeProgressModal);
  btnCloseProgressModal.addEventListener('click', closeProgressModal);
  btnClearLogs.addEventListener('click', clearTerminalLogs);
}

// ==========================================
// CSV FILE HANDLING & PARSING
// ==========================================

function handleCsvFile(file) {
  if (!file.name.endsWith('.csv')) {
    alert('Please upload a valid .csv file.');
    return;
  }

  // Update file input UI info
  selectedFileName.textContent = file.name;
  selectedFileSize.textContent = formatBytes(file.size);
  csvDropZone.style.display = 'none';
  fileDetailsContainer.style.display = 'block';

  // Read file content
  const reader = new FileReader();
  reader.onload = (e) => {
    const text = e.target.result;
    parseCSV(text);
  };
  reader.onerror = () => {
    alert('Failed to read CSV file.');
  };
  reader.readAsText(textOrBlob(file));
}

// Helper to handle UTF-8/encoding if required, standard text reading
function textOrBlob(file) {
  return file;
}

function removeCsvFile() {
  csvFileInput.value = '';
  csvDropZone.style.display = 'flex';
  fileDetailsContainer.style.display = 'none';
  recipients = [];
  selectedRecipientIndex = 0;
  
  updateRecipientsUI();
  updateLivePreview();
}

/**
 * Robust CSV parser that handles commas inside quotes
 */
function parseCSV(text) {
  const lines = text.split(/\r?\n/);
  if (lines.length === 0 || !lines[0].trim()) {
    alert('CSV file is empty.');
    return;
  }

  // Parse lines into cells
  const parsedRows = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    
    const row = parseCSVLine(line);
    parsedRows.push(row);
  }

  if (parsedRows.length < 2) {
    alert('CSV file should have a header row and at least one data row.');
    return;
  }

  const headers = parsedRows[0];
  
  // Find Name & Email columns case-insensitively
  let nameColIdx = -1;
  let emailColIdx = -1;

  for (let i = 0; i < headers.length; i++) {
    const header = headers[i].toLowerCase().replace(/[\s_-]/g, '');
    if (['name', 'fullname', 'recipientname', 'firstnamelastname'].includes(header)) {
      nameColIdx = i;
    } else if (['email', 'emailaddress', 'recipientemail', 'mail'].includes(header)) {
      emailColIdx = i;
    }
  }

  // Fallback map if header names are slightly off
  if (nameColIdx === -1) nameColIdx = 0;
  if (emailColIdx === -1) emailColIdx = Math.min(1, headers.length - 1);

  // Extract recipients
  const parsedRecipients = [];
  for (let r = 1; r < parsedRows.length; r++) {
    const row = parsedRows[r];
    if (row.length === 0 || (row.length === 1 && !row[0])) continue;

    const name = row[nameColIdx] ? row[nameColIdx].trim() : '';
    const email = row[emailColIdx] ? row[emailColIdx].trim() : '';

    if (name || email) {
      parsedRecipients.push({
        name: name || 'Valued Recipient',
        email: email,
        isValid: isValidEmail(email)
      });
    }
  }

  recipients = parsedRecipients;
  selectedRecipientIndex = 0;

  updateRecipientsUI();
  updateLivePreview();
}

/**
 * State machine CSV line splitter
 */
function parseCSVLine(text) {
  let cell = '', cells = [];
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    let char = text[i];
    if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === ',' && !inQuotes) {
      cells.push(cell.trim().replace(/^"|"$/g, ''));
      cell = '';
    } else {
      cell += char;
    }
  }
  cells.push(cell.trim().replace(/^"|"$/g, ''));
  return cells;
}

function isValidEmail(email) {
  const re = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  return re.test(String(email).toLowerCase());
}

function formatBytes(bytes, decimals = 2) {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

// Download Sample CSV
function downloadSampleCsv() {
  const csvContent = "Name,Email\n" +
    "Vishnu,yvr120@gmail.com\n" +
    "Harshith,mharshith33@gmail.com\n" +
    "Kalyan,kalyanmanda96@gmail.com\n" +
    "Invalid User,invalid-email-format";
  
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", "sample_recipients.csv");
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

// ==========================================
// TEMPLATE COMPILING & LIVE PREVIEW
// ==========================================

function insertTagIntoBody(tag) {
  const start = templateBody.selectionStart;
  const end = templateBody.selectionEnd;
  const text = templateBody.value;
  
  templateBody.value = text.substring(0, start) + tag + text.substring(end);
  templateBody.focus();
  templateBody.selectionStart = templateBody.selectionEnd = start + tag.length;
  
  updateLivePreview();
}

function updateLivePreview() {
  if (recipients.length === 0) {
    previewTargetBadge.textContent = 'Previewing: -';
    previewToValue.textContent = 'Select a recipient...';
    previewSubjectValue.textContent = '-';
    previewBodyValue.textContent = '(Choose a recipient above or upload a CSV file to render the personalized template here.)';
    btnSendEmails.disabled = true;
    return;
  }

  // Get selected recipient
  const recipient = recipients[selectedRecipientIndex];
  if (!recipient) return;

  previewTargetBadge.textContent = `Previewing: #${selectedRecipientIndex + 1}`;
  previewToValue.textContent = `"${recipient.name}" <${recipient.email || 'no email'}>`;

  // Compile Subject template
  const subjectText = compileTemplate(templateSubject.value, recipient);
  previewSubjectValue.textContent = subjectText || '(No Subject)';

  // Compile Message Template
  const bodyText = compileTemplate(templateBody.value || getDefaultTemplateBody(), recipient);
  previewBodyValue.textContent = bodyText || '(Empty Message)';

  // Enable send button if we have recipients
  btnSendEmails.disabled = recipients.length === 0;
}

function compileTemplate(template, recipient) {
  if (!template) return '';
  return template
    .replace(/{Name}/g, recipient.name || '')
    .replace(/{Email}/g, recipient.email || '');
}

function getDefaultTemplateBody() {
  return "Hi {Name},\n\nWelcome to Exposys Data Labs Coding Round!";
}

// ==========================================
// SMTP SETTINGS MANAGEMENT
// ==========================================

function updateSimulationUIState() {
  const isSimulation = smtpSimulation.checked;
  smtpInputs.forEach(input => {
    input.disabled = isSimulation;
  });
  smtpTestActions.style.display = isSimulation ? 'none' : 'flex';
}

function saveSmtpSettings() {
  const settings = {
    simulation: smtpSimulation.checked,
    host: document.getElementById('smtp-host').value,
    port: document.getElementById('smtp-port').value,
    secure: document.getElementById('smtp-secure').checked,
    user: document.getElementById('smtp-user').value,
    // Password omitted for security!
    fromName: document.getElementById('smtp-from-name').value,
    fromEmail: document.getElementById('smtp-from-email').value
  };
  localStorage.setItem('mailflow_smtp_settings', JSON.stringify(settings));
}

function loadSmtpSettings() {
  const saved = localStorage.getItem('mailflow_smtp_settings');
  if (!saved) {
    // Fill default template body on load if empty
    templateBody.value = getDefaultTemplateBody();
    return;
  }

  try {
    const settings = JSON.parse(saved);
    smtpSimulation.checked = settings.simulation !== false; // Default true
    document.getElementById('smtp-host').value = settings.host || '';
    document.getElementById('smtp-port').value = settings.port || '';
    document.getElementById('smtp-secure').checked = !!settings.secure;
    document.getElementById('smtp-user').value = settings.user || '';
    document.getElementById('smtp-from-name').value = settings.fromName || 'Exposys Data Labs';
    document.getElementById('smtp-from-email').value = settings.fromEmail || '';
    
    // Set default body template if not stored
    templateBody.value = getDefaultTemplateBody();
  } catch (err) {
    console.error('Error parsing saved SMTP settings', err);
  }
}

async function testSmtpConnection() {
  const smtpConfig = {
    simulation: false,
    host: document.getElementById('smtp-host').value,
    port: document.getElementById('smtp-port').value,
    secure: document.getElementById('smtp-secure').checked,
    user: document.getElementById('smtp-user').value,
    pass: document.getElementById('smtp-pass').value,
    fromName: document.getElementById('smtp-from-name').value,
    fromEmail: document.getElementById('smtp-from-email').value
  };

  if (!smtpConfig.host || !smtpConfig.port || !smtpConfig.user || !smtpConfig.pass) {
    showTestStatus('Please fill in Host, Port, Username, and Password to test.', 'error');
    return;
  }

  showTestStatus('Testing server connection...', 'loading');
  btnTestSmtp.disabled = true;

  try {
    // We send a dummy payload just to trigger Nodemailer's verify method on the backend
    const response = await fetch('/api/send-emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipients: [{ name: 'Test', email: 'test@example.com' }],
        subjectTemplate: 'Connection Test',
        bodyTemplate: 'Connection Test',
        smtpConfig: smtpConfig
      })
    });

    const data = await response.json();
    if (response.ok) {
      showTestStatus('SMTP server connected successfully!', 'success');
      // Abort the task immediately since it was just a connection test
      if (data.taskId) {
        fetch(`/api/send-emails/${data.taskId}/abort`, { method: 'POST' });
      }
    } else {
      showTestStatus(data.error || 'Connection failed.', 'error');
    }
  } catch (err) {
    showTestStatus(`Error connecting to server: ${err.message}`, 'error');
  } finally {
    btnTestSmtp.disabled = false;
  }
}

function showTestStatus(message, type) {
  smtpTestStatus.className = 'test-status-text';
  if (type === 'success') {
    smtpTestStatus.classList.add('status-success');
    smtpTestStatus.textContent = `✓ ${message}`;
  } else if (type === 'error') {
    smtpTestStatus.classList.add('status-error');
    smtpTestStatus.textContent = `✗ ${message}`;
  } else if (type === 'loading') {
    smtpTestStatus.classList.add('status-loading');
    smtpTestStatus.textContent = message;
  }
}

// ==========================================
// RECIPIENT TABLE UI RENDERING
// ==========================================

function updateRecipientsUI() {
  if (recipients.length === 0) {
    tableEmptyState.style.display = 'flex';
    tableContainer.style.display = 'none';
    tableFooter.style.display = 'none';
    recipientCount.textContent = '0 Loaded';
    return;
  }

  tableEmptyState.style.display = 'none';
  tableContainer.style.display = 'block';
  tableFooter.style.display = 'flex';
  recipientCount.textContent = `${recipients.length} Loaded`;

  renderTableRows(recipients);
  updateValidationSummary();
}

function renderTableRows(itemsToRender) {
  recipientTableBody.innerHTML = '';

  itemsToRender.forEach((item, index) => {
    const globalIdx = recipients.indexOf(item);
    const row = document.createElement('tr');
    if (globalIdx === selectedRecipientIndex) {
      row.classList.add('selected');
    }

    row.addEventListener('click', (e) => {
      // Don't select row if click is on action button
      if (e.target.closest('.btn-delete-row')) return;
      
      document.querySelectorAll('#recipient-table-body tr').forEach(r => r.classList.remove('selected'));
      row.classList.add('selected');
      selectedRecipientIndex = globalIdx;
      updateLivePreview();
    });

    const valBadge = item.isValid
      ? `<span class="status-badge valid">✓ Valid</span>`
      : `<span class="status-badge invalid">✗ Invalid</span>`;

    row.innerHTML = `
      <td style="color: var(--text-muted); font-weight: 500;">${globalIdx + 1}</td>
      <td style="font-weight: 600;">${escapeHTML(item.name)}</td>
      <td style="font-family: var(--font-mono); font-size: 0.8rem; color: var(--text-muted);">${escapeHTML(item.email)}</td>
      <td>${valBadge}</td>
      <td style="text-align: center;">
        <button class="btn-delete-row" data-index="${globalIdx}" title="Delete Recipient">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
        </button>
      </td>
    `;

    // Handle delete action inside table
    row.querySelector('.btn-delete-row').addEventListener('click', (e) => {
      const idxToDelete = parseInt(e.currentTarget.getAttribute('data-index'));
      deleteRecipient(idxToDelete);
    });

    recipientTableBody.appendChild(row);
  });
}

function deleteRecipient(index) {
  recipients.splice(index, 1);
  
  if (selectedRecipientIndex >= recipients.length) {
    selectedRecipientIndex = Math.max(0, recipients.length - 1);
  }
  
  updateRecipientsUI();
  updateLivePreview();
}

function updateValidationSummary() {
  const invalidCount = recipients.filter(r => !r.isValid).length;
  if (invalidCount === 0) {
    validationSummary.textContent = '✓ All recipient emails are in valid format.';
    validationSummary.className = 'validation-summary-text status-success';
  } else {
    validationSummary.textContent = `⚠ ${invalidCount} email(s) have invalid format and will be skipped.`;
    validationSummary.className = 'validation-summary-text status-error';
  }
}

function filterRecipientsTable() {
  const query = recipientSearch.value.toLowerCase().trim();
  if (!query) {
    renderTableRows(recipients);
    return;
  }

  const filtered = recipients.filter(r => 
    r.name.toLowerCase().includes(query) || 
    r.email.toLowerCase().includes(query)
  );
  renderTableRows(filtered);
}

function escapeHTML(str) {
  if (!str) return '';
  return str.replace(/[&<>'"]/g, 
    tag => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      "'": '&#39;',
      '"': '&quot;'
    }[tag] || tag)
  );
}

// ==========================================
// EMAIL CAMPAIGN DISPATCH (SSE)
// ==========================================

async function startEmailCampaign() {
  if (recipients.length === 0) {
    alert('Please import recipients before sending.');
    return;
  }

  const isSimulation = smtpSimulation.checked;
  const smtpConfig = {
    simulation: isSimulation,
    host: document.getElementById('smtp-host').value,
    port: document.getElementById('smtp-port').value,
    secure: document.getElementById('smtp-secure').checked,
    user: document.getElementById('smtp-user').value,
    pass: document.getElementById('smtp-pass').value,
    fromName: document.getElementById('smtp-from-name').value,
    fromEmail: document.getElementById('smtp-from-email').value
  };

  // Basic checks if not in simulation
  if (!isSimulation) {
    if (!smtpConfig.host || !smtpConfig.port || !smtpConfig.user || !smtpConfig.pass || !smtpConfig.fromEmail) {
      cardSmtp.classList.remove('collapsed');
      alert('Please fill in all SMTP settings to send real emails.');
      return;
    }
  }

  // Set up progress overlay UI
  progressOverlay.style.display = 'flex';
  campaignStatusSubtitle.textContent = 'Initializing campaign...';
  
  countSent.textContent = '0';
  countFailed.textContent = '0';
  countTotal.textContent = recipients.length.toString();
  progressBarFill.style.width = '0%';
  progressPercentageText.textContent = '0% Completed';
  
  clearTerminalLogs();
  appendTerminalLog(`[System] Initializing campaign in ${isSimulation ? 'SIMULATION' : 'PRODUCTION'} mode.`, 'system');
  appendTerminalLog(`[System] Total Loaded Recipients: ${recipients.length}`, 'system');

  btnAbortCampaign.style.display = 'inline-flex';
  btnDoneCampaign.style.display = 'none';
  btnCloseProgressModal.disabled = true;

  try {
    // Initiate POST request to start task
    const response = await fetch('/api/send-emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipients: recipients,
        subjectTemplate: templateSubject.value,
        bodyTemplate: templateBody.value,
        smtpConfig: smtpConfig
      })
    });

    const data = await response.json();
    if (!response.ok) {
      appendTerminalLog(`[Error] Initialization Failed: ${data.error || 'Server error'}`, 'error');
      campaignStatusSubtitle.textContent = 'Campaign Initialization Failed';
      btnAbortCampaign.style.display = 'none';
      btnDoneCampaign.style.display = 'inline-flex';
      btnCloseProgressModal.disabled = false;
      return;
    }

    activeTaskId = data.taskId;
    appendTerminalLog(`[System] Task created successfully. Task ID: ${activeTaskId}`, 'system');
    
    // Connect to SSE stream
    connectToProgressStream(activeTaskId);
  } catch (err) {
    appendTerminalLog(`[Error] Failed to communicate with server: ${err.message}`, 'error');
    campaignStatusSubtitle.textContent = 'Communication Failure';
    btnAbortCampaign.style.display = 'none';
    btnDoneCampaign.style.display = 'inline-flex';
    btnCloseProgressModal.disabled = false;
  }
}

function connectToProgressStream(taskId) {
  const sseUrl = `/api/send-progress/${taskId}`;
  eventSource = new EventSource(sseUrl);

  eventSource.addEventListener('status', (e) => {
    const data = JSON.parse(e.data);
    updateProgressUI(data.sentCount, data.failedCount, data.totalCount);
    
    if (data.status === 'running') {
      campaignStatusSubtitle.textContent = `Sending emails (${data.sentCount + data.failedCount} / ${data.totalCount})...`;
    }
  });

  eventSource.addEventListener('progress', (e) => {
    const data = JSON.parse(e.data);
    updateProgressUI(data.sentCount, data.failedCount, data.totalCount);
    
    const logType = data.status === 'sent' ? 'success' : (data.status === 'sending' ? 'info' : 'error');
    appendTerminalLog(data.message, logType);
    
    // Highlight table rows if we want, or just log
    if (data.status === 'sending') {
      campaignStatusSubtitle.textContent = `Sending: ${data.recipient.name} <${data.recipient.email}>`;
    }
  });

  eventSource.addEventListener('done', (e) => {
    const data = JSON.parse(e.data);
    updateProgressUI(data.sentCount, data.failedCount, data.totalCount);
    
    appendTerminalLog(`[System] ${data.message || 'Campaign finished processing.'}`, 'system');
    campaignStatusSubtitle.textContent = 'Campaign Completed';
    
    campaignFinished();
  });

  eventSource.addEventListener('aborted', (e) => {
    const data = JSON.parse(e.data);
    updateProgressUI(data.sentCount, data.failedCount, data.totalCount);
    
    appendTerminalLog(`[System] ${data.message || 'Campaign aborted by user.'}`, 'warning');
    campaignStatusSubtitle.textContent = 'Campaign Cancelled';
    
    campaignFinished();
  });

  eventSource.onerror = (err) => {
    console.error('SSE Connection Error:', err);
    appendTerminalLog(`[Warning] SSE feed lost connection. Reconnecting...`, 'warning');
    
    // Check if task is completed on server
    checkTaskStatusFallback(taskId);
  };
}

// Fallback status checker if SSE gets disconnected
async function checkTaskStatusFallback(taskId) {
  try {
    const res = await fetch(`/api/send-progress/${taskId}`);
    if (res.status === 404) {
      appendTerminalLog(`[System] Task is no longer active. Connection closed.`, 'system');
      eventSource.close();
      campaignFinished();
    }
  } catch (err) {
    console.error('Fallback check failed:', err);
  }
}

function updateProgressUI(sent, failed, total) {
  countSent.textContent = sent;
  countFailed.textContent = failed;
  countTotal.textContent = total;

  const totalProcessed = sent + failed;
  const percent = total > 0 ? Math.round((totalProcessed / total) * 100) : 0;
  
  progressBarFill.style.width = `${percent}%`;
  progressPercentageText.textContent = `${percent}% Completed`;
}

async function abortCampaign() {
  if (!activeTaskId) return;
  
  appendTerminalLog(`[System] Sending abort signal...`, 'warning');
  btnAbortCampaign.disabled = true;

  try {
    const res = await fetch(`/api/send-emails/${activeTaskId}/abort`, {
      method: 'POST'
    });
    if (res.ok) {
      appendTerminalLog(`[System] Abort request acknowledged.`, 'warning');
    } else {
      const data = await res.json();
      appendTerminalLog(`[Error] Abort failed: ${data.error || 'Server error'}`, 'error');
      btnAbortCampaign.disabled = false;
    }
  } catch (err) {
    appendTerminalLog(`[Error] Connection failed while sending abort: ${err.message}`, 'error');
    btnAbortCampaign.disabled = false;
  }
}

function campaignFinished() {
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
  
  activeTaskId = null;
  btnAbortCampaign.style.display = 'none';
  btnAbortCampaign.disabled = false;
  btnDoneCampaign.style.display = 'inline-flex';
  btnCloseProgressModal.disabled = false;
}

function closeProgressModal() {
  progressOverlay.style.display = 'none';
}

// ==========================================
// TERMINAL LOG HELPER FUNCTIONS
// ==========================================

function appendTerminalLog(message, type = 'system') {
  const line = document.createElement('div');
  line.classList.add('log-line', `${type}-line`);
  
  const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  line.textContent = `[${timestamp}] ${message}`;
  
  terminalBody.appendChild(line);
  terminalBody.scrollTop = terminalBody.scrollHeight;
}

function clearTerminalLogs() {
  terminalBody.innerHTML = '';
}
