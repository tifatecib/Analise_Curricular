/* Integração Spring Boot + H2.
   A persistência é exclusivamente manual: somente o botão "Salvar Análise"
   envia o estado atual para o banco de dados. */
(() => {
  const api = '/api/protocolos';
  let isSaving = false;

  function setStatus(message, state = 'pending') {
    const badge = document.getElementById('autosave-status-badge');
    if (!badge) return;

    const styles = {
      pending: 'inline-flex items-center gap-1.5 text-[11px] font-semibold bg-amber-500/20 text-amber-100 border border-amber-400/30 px-2.5 py-1 rounded-lg',
      saving: 'inline-flex items-center gap-1.5 text-[11px] font-semibold bg-blue-500/20 text-blue-100 border border-blue-400/30 px-2.5 py-1 rounded-lg',
      saved: 'inline-flex items-center gap-1.5 text-[11px] font-semibold bg-emerald-500/20 text-emerald-100 border border-emerald-400/30 px-2.5 py-1 rounded-lg',
      error: 'inline-flex items-center gap-1.5 text-[11px] font-semibold bg-red-500/20 text-red-100 border border-red-400/30 px-2.5 py-1 rounded-lg'
    };
    badge.className = styles[state] || styles.pending;
    badge.innerHTML = message;
  }

  function currentPayload() {
    if (typeof syncInputsToState === 'function') syncInputsToState();
    return {
      selectedPPC: appState.selectedPPC,
      currentStep: appState.currentStep,
      selectedWorkbenchUCId: appState.selectedWorkbenchUCId,
      minKnowPct: Number(document.getElementById('min-knowledge-pct')?.value || 75),
      minChPct: Number(document.getElementById('min-ch-pct')?.value || 75),
      rawTranscript: document.getElementById('raw-transcript-textarea')?.value || '',
      student: appState.student || {},
      attachedFiles: appState.attachedFiles || [],
      studentCourses: appState.studentCourses || [],
      manualOverrides: appState.manualOverrides || {},
      evaluations: appState.evaluations || {},
      analysisExecuted: Boolean(appState.analysisExecuted),
      actionLog: appState.actionLog || []
    };
  }

  async function refreshDatabaseProtocols(selectedNumero = null) {
    try {
      const response = await fetch(api);
      if (!response.ok) throw new Error('Não foi possível listar os protocolos.');
      const items = await response.json();
      // A listagem não é mais exibida em um seletor. A consulta é feita
      // sob demanda pelo campo "Buscar protocolo" (requisição GET).
    } catch (error) {
      console.error('Falha ao atualizar a lista de protocolos do H2:', error);
    }
  }

  window.searchProtocolByNumber = async function(event) {
    if (event) event.preventDefault();
    const input = document.getElementById('search-protocol-input');
    const numero = (input?.value || '').trim();
    if (!numero) {
      if (typeof showToast === 'function') showToast('Digite o número do protocolo para buscar.', 'warning');
      input?.focus();
      return false;
    }
    try {
      const response = await fetch(`${api}/${encodeURIComponent(numero)}`, { method: 'GET', headers: { 'Accept': 'application/json' } });
      if (!response.ok) {
        if (response.status === 404) throw new Error(`Nenhum protocolo encontrado com o número ${numero}.`);
        throw new Error(`Falha ao consultar o protocolo (HTTP ${response.status}).`);
      }
      // Reutiliza o fluxo de restauração já existente, que recupera todos os campos,
      // disciplinas, ajustes manuais, avaliações e histórico a partir do H2.
      await window.switchActiveSavedProtocol(`DB::${numero}`);
      return false;
    } catch (error) {
      console.error('Erro ao buscar protocolo:', error);
      if (typeof showToast === 'function') showToast(error.message || 'Não foi possível buscar o protocolo.', 'error');
      return false;
    }
  };

  async function saveToDatabase() {
    if (isSaving) return false;
    isSaving = true;
    setStatus('<i class="fa-solid fa-spinner fa-spin"></i> Salvando análise no banco...', 'saving');

    try {
      const data = currentPayload();
      const student = data.student || {};
      const numero = (student.protocol || '').trim();
      const requiredFields = [
        ['name', 'Nome do aluno'],
        ['ies', 'Instituição de ensino de origem'],
        ['course', 'Curso de origem'],
        ['protocol', 'Nº Protocolo Acadêmico']
      ];
      for (const [field, label] of requiredFields) {
        if (!String(student[field] || '').trim()) throw new Error(`Preencha o campo obrigatório: ${label}.`);
      }
      if (!data.analysisExecuted && !appState.analysisExecuted) {
        throw new Error('Execute a análise na Etapa 3 antes de salvar o protocolo.');
      }

      const response = await fetch(api, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          numero,
          matrizPpc: data.selectedPPC || '2025',
          nomeAluno: student.name || '',
          iesOrigem: student.ies || '',
          cursoOrigem: student.course || '',
          dadosJson: JSON.stringify(data)
        })
      });

      if (!response.ok) {
        let detail = '';
        try { detail = await response.text(); } catch (_) {}
        throw new Error(detail || `Falha HTTP ${response.status}`);
      }

      await refreshDatabaseProtocols(numero);
      window.analysisHasUnsavedChanges = false;
      window.dispatchEvent(new Event('analysis-saved'));
      const time = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      setStatus(`<i class="fa-solid fa-circle-check"></i> Análise salva no H2 às ${time}`, 'saved');
      if (typeof showToast === 'function') {
        showToast(`Análise ${numero} salva com sucesso no banco de dados.`, 'success');
      }
      return true;
    } catch (error) {
      console.error('Falha ao salvar análise no H2:', error);
      setStatus('<i class="fa-solid fa-triangle-exclamation"></i> Não foi possível salvar a análise', 'error');
      if (typeof showToast === 'function') showToast(error.message || 'Erro ao salvar análise.', 'error');
      return false;
    } finally {
      isSaving = false;
    }
  }

  // Chamadas automáticas antigas passam a apenas indicar que existem alterações pendentes.
  // Nenhuma delas grava no localStorage, no H2 ou em serviço externo.
  window.persistCurrentProtocolWorkspace = function() {
    if (!isRestoringState) { window.analysisHasUnsavedChanges = true; setStatus('<i class="fa-solid fa-circle-exclamation"></i> Alterações ainda não salvas', 'pending'); }
  };
  window.scheduleAutosave = function() {
    window.analysisHasUnsavedChanges = true;
    setStatus('<i class="fa-solid fa-circle-exclamation"></i> Alterações ainda não salvas', 'pending');
  };

  // Único ponto de gravação: botão "Salvar Análise" da Etapa 4.
  window.forceSaveProtocolNow = async function() {
    if (typeof syncInputsToState === 'function') syncInputsToState();
    if (typeof appState !== 'undefined') {
      appState.actionLog = appState.actionLog || [];
      appState.actionLog.unshift({
        timestamp: new Date().toLocaleString('pt-BR'),
        action: 'Análise Salva Manualmente',
        detail: `Salvamento manual do protocolo ${appState.student?.protocol || ''}.`
      });
      appState.actionLog = appState.actionLog.slice(0, 150);
      if (typeof updateAuditLogCounter === 'function') updateAuditLogCounter();
    }
    await saveToDatabase();
  };

  // Exportação: menu simples junto ao botão Exportar como...
  window.toggleExportMenu = function() {
    const menu = document.getElementById('export-as-menu');
    const button = document.getElementById('export-as-button');
    if (!menu) return;
    const willOpen = menu.classList.contains('hidden');
    menu.classList.toggle('hidden', !willOpen);
    if (button) button.setAttribute('aria-expanded', String(willOpen));
  };
  window.closeExportMenu = function() {
    const menu = document.getElementById('export-as-menu');
    const button = document.getElementById('export-as-button');
    if (menu) menu.classList.add('hidden');
    if (button) button.setAttribute('aria-expanded', 'false');
  };
  document.addEventListener('click', event => {
    const menu = document.getElementById('export-as-menu');
    const button = document.getElementById('export-as-button');
    if (menu && button && !menu.contains(event.target) && !button.contains(event.target)) {
      window.closeExportMenu();
    }
  });

  // Não consultar nem sincronizar Google Sheets. A lista vem somente do H2 local.
  window.scheduleCloudSync = function() {};
  window.syncProtocolToExcelDBSilently = function() {};
  window.pullSingleProtocolFromCloudIfNewer = async function() {};
  window.pullAllProtocolsFromCloud = async function() {};
  window.pushCurrentNowToCloud = async function() {};
  window.syncAllFromCloudNow = async function() { await refreshDatabaseProtocols(); };
  window.openCloudConfigModal = function() {};
  window.saveCloudApiUrl = function() {};
  window.resetDefaultCloudApiUrl = function() {};
  window.closeCloudConfigModal = function() {};

  const originalSwitch = window.switchActiveSavedProtocol;
  window.switchActiveSavedProtocol = async function(key) {
    if (key && key.startsWith('DB::')) {
      const numero = key.slice(4);
      try {
        const response = await fetch(`${api}/${encodeURIComponent(numero)}`);
        if (!response.ok) throw new Error('Protocolo não encontrado no H2.');
        const saved = await response.json();
        const data = JSON.parse(saved.dadosJson);
        isRestoringState = true;
        appState.selectedPPC = data.selectedPPC || saved.matrizPpc || '2025';
        appState.currentStep = data.currentStep || 1;
        appState.selectedWorkbenchUCId = data.selectedWorkbenchUCId || null;
        appState.student = data.student || { name: '', ies: '', course: '', protocol: numero };
        appState.student.protocol = numero;
        appState.attachedFiles = data.attachedFiles || [];
        appState.studentCourses = data.studentCourses || [];
        appState.manualOverrides = data.manualOverrides || {};
        appState.evaluations = data.evaluations || {};
        appState.analysisExecuted = Boolean(data.analysisExecuted || Object.keys(appState.evaluations).length);
        appState.actionLog = data.actionLog || [];

        document.getElementById('global-ppc-select').value = appState.selectedPPC;
        document.getElementById('student-name').value = appState.student.name || '';
        document.getElementById('student-ies').value = appState.student.ies || '';
        document.getElementById('student-course').value = appState.student.course || '';
        document.getElementById('student-protocol').value = numero;
        document.getElementById('min-knowledge-pct').value = data.minKnowPct || 75;
        document.getElementById('min-ch-pct').value = data.minChPct || 75;
        document.getElementById('raw-transcript-textarea').value = data.rawTranscript || '';
        isRestoringState = false;
        window.analysisHasUnsavedChanges = false;

        if (typeof populateSemesterFilter === 'function') populateSemesterFilter();
        if (typeof renderAttachedFiles === 'function') renderAttachedFiles();
        if (typeof renderStudentCoursesTable === 'function') renderStudentCoursesTable();
        if (typeof renderPPCTable === 'function') renderPPCTable();
        if (typeof updateManualCounterBadge === 'function') updateManualCounterBadge();
        if (typeof updateAuditLogCounter === 'function') updateAuditLogCounter();
        if (typeof renderWorkbenchAll === 'function' && data.currentStep === 3) renderWorkbenchAll();
        if (typeof renderFinalReport === 'function' && data.currentStep === 4) renderFinalReport();
        if (typeof switchStep === 'function') switchStep(data.currentStep || 1);

        setStatus('<i class="fa-solid fa-circle-check"></i> Protocolo carregado do banco H2', 'saved');
        if (typeof showToast === 'function') showToast(`Protocolo ${numero} carregado do banco H2.`, 'success');
      } catch (error) {
        isRestoringState = false;
        if (typeof showToast === 'function') showToast(error.message, 'error');
      }
      return;
    }
    if (typeof originalSwitch === 'function') return originalSwitch(key);
  };

  document.addEventListener('DOMContentLoaded', () => refreshDatabaseProtocols());
  window.exportSavedProtocolExcelFromDatabase = function(numero) {
    window.location.href = `${api}/${encodeURIComponent(numero)}/excel`;
  };
})();
