if (window.pdfjsLib) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }

    // =========================================================================
    // 1. CURRICULUM DATASETS — carregados exclusivamente do banco H2
    // =========================================================================
    const PPC_MATRICES = {};


    // Helper: Split any syllabus string into granular knowledge topic objects
    function splitSyllabusIntoTopics(idPrefix, syllabusText) {
      const parts = syllabusText
        .split(/[.;]+/)
        .map(s => s.trim())
        .filter(s => s.length > 4);
      return parts.map((text, idx) => ({
        id: `${idPrefix}-T${idx + 1}`,
        text
      }));
    }

    // =========================================================================
    // 2. APPLICATION STATE WITH PERSISTENT MANUAL OVERRIDES & MAPPINGS
    // =========================================================================
    const PROTOCOL_WORKSPACES_KEY = "senai_italo_bologna_protocol_workspaces_v1";
    const ACTIVE_PROTOCOL_KEY_STORAGE = "senai_italo_bologna_active_protocol_key_v1";

    let appState = {
      activeStorageKey: null, // Unique key per saved protocol (e.g. "PROTO-2026-0942__2025")
      selectedPPC: "2025",
      currentStep: 1,
      selectedWorkbenchUCId: "25-M2-01", // Default selected UC in Step 3
      student: {
        name: "",
        ies: "",
        course: "",
        protocol: ""
      },
      analysisExecuted: false,
      attachedFiles: [],
      studentCourses: [], // { id, name, ies, ch, grade, status, eligible, syllabus, topics: [{id, text, courseId, courseName}] }
      manualOverrides: {},
      evaluations: {},
      actionLog: [], // [{ timestamp, action, detail }]
      remapContext: null
    };

    // =========================================================================
    // 3. ELIGIBILITY & NLP SEMANTIC SIMILARITY HELPERS
    // =========================================================================
    function isCourseEligible(statusStr) {
      const s = (statusStr || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      if (s.includes("retid") || s.includes("reprov") || s.includes("cursand") || s.includes("tranc") || s.includes("desist") || s.includes("reprob")) {
        return false;
      }
      if (s.includes("aprov") || s.includes("aproveit") || s.includes("dispens") || s.includes("equival") || s.includes("concluid")) {
        return true;
      }
      return false;
    }

    const STOPWORDS = new Set([
      "de", "da", "do", "das", "dos", "e", "em", "para", "com", "por", "a", "o", "as", "os",
      "um", "uma", "uns", "umas", "no", "na", "nos", "nas", "ao", "aos", "pelo", "pela",
      "sobre", "entre", "como", "mais", "sua", "seu", "suas", "seus", "aplicada", "aplicado",
      "introducao", "geral", "basica", "basico", "conceitos", "fundamentos", "nocoes", "estudo", "analise"
    ]);

    const DOMAIN_SYNONYMS = {
      "cad": "desenho computadorizado modelagem 3d 2d projetivo",
      "cam": "manufatura auxiliada computador usinagem trajetoria",
      "cae": "simulacao elementos finitos fea cfd",
      "mef": "elementos finitos simulacao estrutural",
      "fea": "elementos finitos simulacao estrutural",
      "cnc": "comando numerico computadorizado programacao iso",
      "clp": "controlador logico programavel automacao",
      "edo": "equacoes diferenciais ordinarias",
      "pdp": "desenvolvimento produtos projeto",
      "qfd": "desdobramento funcao qualidade",
      "dfma": "manufatura montagem projeto",
      "cep": "controle estatistico processo cartas controle",
      "pcp": "planejamento controle producao mrp",
      "tpm": "manutencao produtiva total",
      "rcm": "manutencao centrada confiabilidade",
      "fmea": "analise modos falhas efeitos",
      "end": "ensaios nao destrutivos inspecao",
      "zta": "zona termicamente afetada soldagem",
      "npsh": "cavitacao bombas hidraulicas",
      "vpl": "valor presente liquido engenharia economica",
      "tir": "taxa interna retorno engenharia economica",
      "gdt": "tolerancias geometricas dimensionais",
      "abnt": "normas tecnicas normalizacao",
      "estatica": "equilibrio corpos rigidos trelicas esforcos"
    };

    function normalizeTokens(text) {
      let clean = (text || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

      for (const [abbr, exp] of Object.entries(DOMAIN_SYNONYMS)) {
        const re = new RegExp(`\\b${abbr}\\b`, "g");
        if (re.test(clean)) clean += " " + exp;
      }

      return clean
        .split(" ")
        .filter(w => w.length > 2 && !STOPWORDS.has(w))
        .map(w => {
          if (w.endsWith("coes")) return w.slice(0, -4) + "cao";
          if (w.endsWith("mentos")) return w.slice(0, -5);
          if (w.endsWith("mento")) return w.slice(0, -4);
          if (w.endsWith("icas")) return w.slice(0, -3);
          if (w.endsWith("icos")) return w.slice(0, -3);
          if (w.endsWith("ica")) return w.slice(0, -2);
          if (w.endsWith("ico")) return w.slice(0, -2);
          if (w.endsWith("ais")) return w.slice(0, -3) + "al";
          if (w.endsWith("es") && w.length > 5) return w.slice(0, -2);
          if (w.endsWith("s") && w.length > 4) return w.slice(0, -1);
          return w;
        });
    }

    function computeTopicToOriginTopicsScore(targetTopicText, originTopicsList) {
      if (!originTopicsList || originTopicsList.length === 0) return { bestScore: 0, matchedTopics: [] };
      const targetTokens = new Set(normalizeTokens(targetTopicText));
      if (targetTokens.size === 0) return { bestScore: 0, matchedTopics: [] };

      let bestScore = 0;
      const matchedTopics = [];

      originTopicsList.forEach(ot => {
        const otTokens = new Set(normalizeTokens(ot.text));
        if (otTokens.size === 0) return;
        let hits = 0;
        targetTokens.forEach(t => {
          if (otTokens.has(t)) hits++;
        });
        const ratio = Math.min(1, (hits / targetTokens.size) * 1.25);
        if (ratio >= 0.42) {
          matchedTopics.push(ot);
        }
        if (ratio > bestScore) bestScore = ratio;
      });

      return { bestScore, matchedTopics };
    }

    function computeCourseGroupCompatibility(ppcCourse, originCourses) {
      if (!originCourses || originCourses.length === 0) {
        return { knowledgePct: 0, topicEvaluations: {} };
      }

      const allOriginTopics = originCourses.flatMap(c => c.topics);
      const originFullTokens = new Set(
        normalizeTokens(originCourses.map(c => `${c.name} ${c.syllabus}`).join(" "))
      );
      const ppcTitleTokens = new Set(normalizeTokens(ppcCourse.name));
      let titleHits = 0;
      ppcTitleTokens.forEach(t => { if (originFullTokens.has(t)) titleHits++; });
      const titleAffinity = ppcTitleTokens.size > 0 ? (titleHits / ppcTitleTokens.size) : 0;

      const topicEvaluations = {};
      let scoreSum = 0;

      ppcCourse.topics.forEach(tTopic => {
        const tTokens = new Set(normalizeTokens(tTopic.text));
        let tokenHits = 0;
        tTokens.forEach(t => { if (originFullTokens.has(t)) tokenHits++; });
        const tokenRatio = tTokens.size > 0 ? (tokenHits / tTokens.size) : 0;

        const { bestScore, matchedTopics } = computeTopicToOriginTopicsScore(tTopic.text, allOriginTopics);
        const combined = Math.min(1, Math.max(tokenRatio * 1.15, bestScore) + (titleAffinity >= 0.5 ? 0.08 : 0));

        let status = "NAO_ATENDIDO";
        let weight = 0;
        if (combined >= 0.58) {
          status = "ATENDIDO";
          weight = 1.0;
        } else if (combined >= 0.34) {
          status = "PARCIAL";
          weight = 0.5;
        }

        scoreSum += weight;
        topicEvaluations[tTopic.id] = {
          status,
          mappedOriginTopics: matchedTopics.slice(0, 3)
        };
      });

      const knowledgePct = ppcCourse.topics.length > 0
        ? Math.round((scoreSum / ppcCourse.topics.length) * 100)
        : 0;

      return { knowledgePct, topicEvaluations };
    }

    // =========================================================================
    // 4. UI NAVIGATION & TOASTS
    // =========================================================================
    function showToast(message, type = "info") {
      const container = document.getElementById("toast-container");
      const toast = document.createElement("div");
      const styles = {
        success: "bg-emerald-700 text-white border-emerald-500",
        error: "bg-rose-700 text-white border-rose-500",
        warning: "bg-amber-600 text-white border-amber-400",
        info: "bg-senai-navy text-white border-senai-light"
      };
      const icons = {
        success: "fa-circle-check",
        error: "fa-circle-exclamation",
        warning: "fa-triangle-exclamation",
        info: "fa-circle-info"
      };
      toast.className = `${styles[type] || styles.info} border px-4 py-3 rounded-xl shadow-lg flex items-center gap-3 text-xs sm:text-sm font-medium transition-all duration-300`;
      toast.innerHTML = `<i class="fa-solid ${icons[type] || icons.info} text-base"></i><span class="flex-1">${message}</span>`;
      container.appendChild(toast);
      setTimeout(() => {
        toast.style.opacity = "0";
        setTimeout(() => toast.remove(), 300);
      }, 4200);
    }

    function invalidateCurricularAnalysis() {
      appState.analysisExecuted = false;
      appState.evaluations = {};
      if (appState.currentStep === 3) renderWorkbenchAll();
      if (appState.currentStep === 4) renderFinalReport();
    }

    function goToStep3() {
      const protocolInput = document.getElementById("student-protocol");
      const protocol = (protocolInput?.value || "").trim();
      if (!protocol) {
        protocolInput?.setCustomValidity("O número do protocolo acadêmico é obrigatório para avançar.");
        protocolInput?.reportValidity();
        protocolInput?.focus();
        showToast("Preencha o Nº Protocolo Acadêmico antes de avançar.", "warning");
        return;
      }
      protocolInput.setCustomValidity("");
      syncInputsToState();
      switchStep(3);
    }

    function switchStep(stepNum) {
      appState.currentStep = stepNum;
      document.querySelectorAll(".step-panel").forEach(p => p.classList.add("hidden"));
      document.getElementById(`panel-step-${stepNum}`).classList.remove("hidden");

      for (let i = 1; i <= 4; i++) {
        const btn = document.getElementById(`step-btn-${i}`);
        const badge = btn.querySelector("span");
        if (i === stepNum) {
          btn.className = "step-btn flex items-center gap-3 px-4 py-2.5 rounded-xl text-left transition bg-white text-senai-navy shadow-md font-bold";
          badge.className = "w-7 h-7 rounded-full bg-senai-blue text-white flex items-center justify-center text-xs font-extrabold shrink-0";
        } else {
          btn.className = "step-btn flex items-center gap-3 px-4 py-2.5 rounded-xl text-left transition bg-white/10 text-blue-100 hover:bg-white/20 font-semibold";
          badge.className = "w-7 h-7 rounded-full bg-white/20 text-white flex items-center justify-center text-xs font-extrabold shrink-0";
        }
      }

      if (stepNum === 3) {
        renderWorkbenchAll();
      } else if (stepNum === 4) {
        renderFinalReport();
      }
    }

    // =========================================================================
    // 5. ETAPA 1 — MATRIZ CURRICULAR (PPC 2019 & PPC 2025)
    // =========================================================================
    function handlePPCChange() {
      appState.selectedPPC = document.getElementById("global-ppc-select").value;
      const ppc = PPC_MATRICES[appState.selectedPPC];
      appState.selectedWorkbenchUCId = ppc.courses[0].id;
      appState.manualOverrides = {};
      invalidateCurricularAnalysis();

      document.getElementById("ppc-heading").textContent = `Matriz Curricular Oficial — ${ppc.name}`;
      document.getElementById("ppc-hours-badge").textContent = `${ppc.totalHours.toLocaleString("pt-BR")}h • ${ppc.courses.length} UCs`;
      document.getElementById("ppc-subheading").textContent = ppc.subtitle;
      document.getElementById("step1-sub").textContent = `PPC ${appState.selectedPPC} (${ppc.totalHours.toLocaleString("pt-BR")}h)`;
      document.getElementById("col1-ppc-badge").textContent = `PPC ${appState.selectedPPC}`;

      populateSemesterFilter();
      renderPPCTable();

      if (appState.currentStep === 3) renderWorkbenchAll();
      if (appState.currentStep === 4) renderFinalReport();

      showToast(`Matriz alterada para ${ppc.name} (${ppc.totalHours.toLocaleString("pt-BR")}h).`, "info");
    }

    function populateSemesterFilter() {
      const ppc = PPC_MATRICES[appState.selectedPPC];
      const periods = [...new Set(ppc.courses.map(c => c.period))];
      const sel = document.getElementById("ppc-semester-filter");
      sel.innerHTML = `<option value="ALL">Todos os Semestres/Módulos (${periods.length})</option>`;
      periods.forEach(p => {
        sel.innerHTML += `<option value="${p}">${p}</option>`;
      });
    }

    function renderPPCTable() {
      const ppc = PPC_MATRICES[appState.selectedPPC];
      const search = document.getElementById("ppc-search-input").value.toLowerCase().trim();
      const semFilter = document.getElementById("ppc-semester-filter").value;
      const tbody = document.getElementById("ppc-table-body");

      const filtered = ppc.courses.filter(c => {
        const matchSem = semFilter === "ALL" || c.period === semFilter;
        const matchSearch = !search ||
          c.code.toLowerCase().includes(search) ||
          c.name.toLowerCase().includes(search) ||
          c.syllabus.toLowerCase().includes(search);
        return matchSem && matchSearch;
      });

      if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="py-8 text-center text-slate-400">Nenhuma unidade curricular encontrada para o filtro selecionado.</td></tr>`;
        return;
      }

      tbody.innerHTML = filtered.map(c => `
        <tr class="hover:bg-senai-sky/40 transition align-top">
          <td class="py-3 px-4 font-mono text-xs font-bold text-slate-600 whitespace-nowrap">${c.code}</td>
          <td class="py-3 px-4 font-semibold text-senai-blue whitespace-nowrap">${c.period}</td>
          <td class="py-3 px-4 font-bold text-slate-900">${c.name}</td>
          <td class="py-3 px-4 text-center">
            <span class="bg-slate-100 text-slate-800 font-bold px-2.5 py-1 rounded-lg border border-slate-200">${c.ch}h</span>
          </td>
          <td class="py-3 px-4 text-xs text-slate-600">
            <div class="line-clamp-2" id="ppc-summary-${c.id}">${c.syllabus}</div>
            <div id="ppc-topics-${c.id}" class="hidden mt-2 space-y-1 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
              <div class="text-[11px] font-bold uppercase text-senai-navy mb-1">Tópicos Granulares de Conhecimento (${c.topics.length}):</div>
              ${c.topics.map((t, i) => `<div class="text-xs text-slate-700"><span class="font-bold text-senai-blue">${i + 1}.</span> ${t.text}</div>`).join("")}
            </div>
          </td>
          <td class="py-3 px-4 text-center whitespace-nowrap">
            <button onclick="togglePPCTopics('${c.id}')" class="text-xs font-semibold text-senai-blue hover:bg-senai-sky px-2.5 py-1.5 rounded-lg border border-senai-blue/25 transition">
              <i class="fa-solid fa-list-ul mr-1"></i> ${c.topics.length} tópicos
            </button>
          </td>
        </tr>
      `).join("");
    }

    // Todas as matrizes PPC são carregadas e persistidas no H2 pela API Spring Boot.
    const PPC_API_URL = "/api/ppcs";
    const LEGACY_CUSTOM_PPC_STORAGE_KEY = "senai_custom_ppc_matrices_v1";

    async function loadPPCsFromDatabase() {
      const response = await fetch(PPC_API_URL, { headers: { "Accept": "application/json" } });
      if (!response.ok) throw new Error(`Não foi possível carregar as matrizes PPC do banco (HTTP ${response.status}).`);
      const matrices = await response.json();
      if (!Array.isArray(matrices) || !matrices.length) throw new Error("Nenhuma matriz PPC foi encontrada no banco de dados.");

      // Migra PPCs personalizados antigos do localStorage para o H2 uma única vez.
      try {
        const legacy = JSON.parse(localStorage.getItem(LEGACY_CUSTOM_PPC_STORAGE_KEY) || "{}");
        for (const [id, ppc] of Object.entries(legacy)) {
          if (!id.startsWith("CUSTOM_") || !ppc || !Array.isArray(ppc.courses)) continue;
          const migration = await fetch(PPC_API_URL, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id, name: ppc.name, totalHours: ppc.totalHours, subtitle: ppc.subtitle || "Matriz curricular personalizada.", courses: ppc.courses })
          });
          if (!migration.ok) throw new Error(`Falha ao migrar a matriz ${ppc.name || id} para o H2.`);
        }
        localStorage.removeItem(LEGACY_CUSTOM_PPC_STORAGE_KEY);
      } catch (migrationError) {
        console.error("Não foi possível migrar todos os PPCs antigos do navegador:", migrationError);
        showToast("As matrizes do banco foram carregadas, mas houve falha ao migrar algum PPC antigo deste navegador.", "warning");
      }

      const finalResponse = await fetch(PPC_API_URL, { headers: { "Accept": "application/json" } });
      if (!finalResponse.ok) throw new Error("Não foi possível atualizar a lista de PPCs após a migração.");
      const persistedMatrices = await finalResponse.json();
      Object.keys(PPC_MATRICES).forEach(id => delete PPC_MATRICES[id]);
      persistedMatrices.forEach(ppc => {
        ppc.courses = (ppc.courses || []).map(course => ({
          ...course, topics: splitSyllabusIntoTopics(course.id, course.syllabus || "")
        }));
        PPC_MATRICES[ppc.id] = ppc;
      });

      const select = document.getElementById("global-ppc-select");
      const previousSelection = select.value && PPC_MATRICES[select.value] ? select.value : (PPC_MATRICES["2025"] ? "2025" : persistedMatrices[0].id);
      select.innerHTML = "";
      persistedMatrices.forEach(ppc => {
        const option = document.createElement("option");
        option.value = ppc.id;
        option.textContent = `${ppc.name} (${Number(ppc.totalHours).toLocaleString("pt-BR")}h)`;
        select.appendChild(option);
      });
      select.value = previousSelection;
      appState.selectedPPC = previousSelection;
    }

    function openAddPPCModal() {
      const modal = document.getElementById("add-ppc-modal");
      modal.classList.remove("hidden"); modal.classList.add("flex");
    }
    function closeAddPPCModal() {
      const modal = document.getElementById("add-ppc-modal");
      modal.classList.add("hidden"); modal.classList.remove("flex");
    }
    async function saveCustomPPC() {
      const name = document.getElementById("new-ppc-name").value.trim();
      const yearRaw = document.getElementById("new-ppc-year").value.trim();
      const totalHours = Number(document.getElementById("new-ppc-hours").value);
      const rawCourses = document.getElementById("new-ppc-courses").value.trim();
      if (!name || !yearRaw || !Number.isFinite(totalHours) || totalHours <= 0 || !rawCourses) {
        showToast("Preencha nome, identificador, carga horária e ao menos uma disciplina.", "warning"); return;
      }
      const id = `CUSTOM_${yearRaw.replace(/[^a-zA-Z0-9_-]/g, "_")}_${Date.now()}`;
      const courses = rawCourses.split(/\r?\n/).map((line, index) => {
        const fields = line.split("|").map(value => value.trim());
        if (fields.length < 5 || fields.slice(0, 4).some(value => !value)) return null;
        const [code, period, courseName, chRaw, ...syllabusParts] = fields;
        const ch = Number(chRaw.replace(",", "."));
        const syllabus = syllabusParts.join("|").trim();
        if (!Number.isFinite(ch) || ch <= 0 || !courseName || !syllabus) return null;
        const courseId = `${id}-UC${index + 1}`;
        return { id: courseId, code, period, name: courseName, ch, syllabus };
      }).filter(Boolean);
      if (!courses.length) {
        showToast("Nenhuma disciplina válida. Confira o formato Código | Período | Nome | CH | Ementa.", "error"); return;
      }

      const ppc = { id, name, totalHours, subtitle: `Matriz curricular personalizada • ${courses.length} unidades curriculares.`, courses };
      try {
        const response = await fetch(PPC_API_URL, {
          method: "POST", headers: { "Content-Type": "application/json", "Accept": "application/json" },
          body: JSON.stringify(ppc)
        });
        if (!response.ok) {
          const detail = await response.text();
          throw new Error(detail || `Falha ao salvar PPC no banco (HTTP ${response.status}).`);
        }
        const savedPpc = await response.json();
        savedPpc.courses = (savedPpc.courses || []).map(course => ({
          ...course, topics: splitSyllabusIntoTopics(course.id, course.syllabus || "")
        }));
        PPC_MATRICES[savedPpc.id] = savedPpc;
        const select = document.getElementById("global-ppc-select");
        const option = document.createElement("option"); option.value = savedPpc.id;
        option.textContent = `${savedPpc.name} (${Number(savedPpc.totalHours).toLocaleString("pt-BR")}h)`;
        select.appendChild(option);
        select.value = savedPpc.id; appState.selectedPPC = savedPpc.id;
        closeAddPPCModal(); handlePPCChange();
        ["new-ppc-name", "new-ppc-year", "new-ppc-hours", "new-ppc-courses"].forEach(field => document.getElementById(field).value = "");
        showToast(`Matriz ${name} salva no banco de dados H2.`, "success");
      } catch (error) {
        console.error("Erro ao salvar PPC:", error);
        showToast(error.message || "Não foi possível salvar a matriz no banco de dados.", "error");
      }
    }
    window.openAddPPCModal = openAddPPCModal;
    window.closeAddPPCModal = closeAddPPCModal;
    window.saveCustomPPC = saveCustomPPC;

    function togglePPCTopics(ucId) {
      const box = document.getElementById(`ppc-topics-${ucId}`);
      if (box) box.classList.toggle("hidden");
    }

    // =========================================================================
    // 6. ETAPA 2 — DOCUMENT UPLOAD, EXTRACTION & STUDENT COURSES TRIAGE
    // =========================================================================
    function setupFileDropZone() {
      const zone = document.getElementById("file-drop-zone");
      const input = document.getElementById("student-file-input");

      zone.addEventListener("click", () => input.click());
      zone.addEventListener("dragover", e => {
        e.preventDefault();
        zone.classList.add("border-senai-blue", "bg-blue-100/70");
      });
      zone.addEventListener("dragleave", () => {
        zone.classList.remove("border-senai-blue", "bg-blue-100/70");
      });
      zone.addEventListener("drop", e => {
        e.preventDefault();
        zone.classList.remove("border-senai-blue", "bg-blue-100/70");
        if (e.dataTransfer.files.length) processUploadedFiles(e.dataTransfer.files);
      });

      input.addEventListener("change", e => {
        if (e.target.files.length) {
          processUploadedFiles(e.target.files);
          input.value = "";
        }
      });
    }

    async function processUploadedFiles(fileList) {
      const files = Array.from(fileList);
      for (const file of files) {
        const ext = file.name.split(".").pop().toLowerCase();
        try {
          let text = "";
          if (ext === "txt") {
            text = await file.text();
          } else if (ext === "json") {
            const parsed = JSON.parse(await file.text());
            if (Array.isArray(parsed)) {
              parsed.forEach(item => {
                if (item.nome || item.name || item.disciplina) {
                  addStudentCourse({
                    name: item.nome || item.name || item.disciplina,
                    ies: item.ies || document.getElementById("student-ies").value || "IES Origem",
                    ch: Number(item.ch || item.carga_horaria || 60),
                    grade: String(item.nota || item.grade || "7.5"),
                    status: item.situacao || item.status || "Aprovado",
                    syllabus: item.ementa || item.syllabus || item.nome || ""
                  });
                }
              });
              appState.attachedFiles.push({ name: file.name, size: file.size, label: "Importado (JSON)" });
              renderAttachedFiles();
              renderStudentCoursesTable();
              invalidateCurricularAnalysis();
              showToast(`JSON "${file.name}" importado com sucesso!`, "success");
              continue;
            }
            text = JSON.stringify(parsed, null, 2);
          } else if (ext === "csv") {
            parseCSVContent(await file.text());
            appState.attachedFiles.push({ name: file.name, size: file.size, label: "Importado (CSV)" });
            renderAttachedFiles();
            invalidateCurricularAnalysis();
            showToast(`Planilha CSV "${file.name}" importada!`, "success");
            continue;
          } else if (ext === "pdf") {
            showToast(`Extraindo texto de "${file.name}"...`, "info");
            text = await extractPDFText(file);
          } else if (ext === "docx") {
            showToast(`Extraindo texto de "${file.name}"...`, "info");
            text = await extractDOCXText(file);
          } else {
            showToast(`Formato .${ext} não suportado.`, "error");
            continue;
          }

          if (text.trim()) {
            const ta = document.getElementById("raw-transcript-textarea");
            ta.value += (ta.value ? "\n\n" : "") + `--- DOCUMENTO: ${file.name} ---\n` + text.trim();
            appState.attachedFiles.push({ name: file.name, size: file.size, label: "Texto Extraído" });
            renderAttachedFiles();
            parseTranscriptText();
          }
        } catch (err) {
          console.error(err);
          showToast(`Erro ao ler "${file.name}": ${err.message}`, "error");
        }
      }
    }

    async function extractPDFText(file) {
      const buf = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
      let out = "";
      for (let p = 1; p <= pdf.numPages; p++) {
        const page = await pdf.getPage(p);
        const content = await page.getTextContent();
        out += content.items.map(i => i.str).join(" ") + "\n";
      }
      return out;
    }

    async function extractDOCXText(file) {
      const buf = await file.arrayBuffer();
      const res = await mammoth.extractRawText({ arrayBuffer: buf });
      return res.value;
    }

    function renderAttachedFiles() {
      const el = document.getElementById("attached-files-list");
      el.innerHTML = appState.attachedFiles.map(f => `
        <div class="flex items-center justify-between bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl text-xs">
          <div class="flex items-center gap-2 truncate">
            <i class="fa-solid fa-file-lines text-senai-blue"></i>
            <span class="font-semibold text-slate-700 truncate">${f.name}</span>
            <span class="text-slate-400">(${(f.size / 1024).toFixed(1)} KB)</span>
          </div>
          <span class="bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded">${f.label}</span>
        </div>
      `).join("");
    }

    function parseCSVContent(csv) {
      const lines = csv.split(/\r?\n/).filter(l => l.trim());
      if (lines.length < 2) return;
      const sep = lines[0].includes(";") ? ";" : ",";
      const defaultIES = document.getElementById("student-ies").value.trim() || "IES de Origem";
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(sep).map(c => c.replace(/^"|"$/g, "").trim());
        if (cols[0]) {
          addStudentCourse({
            name: cols[0],
            ies: cols[4] || defaultIES,
            ch: parseInt(cols[1]) || 60,
            grade: cols[2] || "7.5",
            status: cols[3] || "Aprovado",
            syllabus: cols[5] || cols[4] || cols[0]
          });
        }
      }
      renderStudentCoursesTable();
    }

    function downloadSampleCSV() {
      const content = "Disciplina;Carga_Horaria;Nota;Situacao;IES_Origem;Ementa_Conhecimentos\n" +
        "\"Cálculo Diferencial e Integral I\";60;\"8.5\";\"Aprovado\";\"UFG\";\"Funções reais, limites, continuidade, derivadas, regras de derivação e aplicações de derivadas.\"\n" +
        "\"Cálculo Diferencial e Integral II\";60;\"7.8\";\"Aprovado\";\"UFG\";\"Integral indefinida e definida, Teorema Fundamental do Cálculo, técnicas de integração, áreas e volumes.\"\n" +
        "\"Resistência dos Materiais I\";60;\"4.0\";\"Retido / Reprovado\";\"UFG\";\"Tensão e deformação normal, carregamento axial e torção.\"\n";
      const blob = new Blob(["\uFEFF" + content], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "modelo_historico_italo_bologna.csv";
      a.click();
    }

    function parseTranscriptText() {
      const text = document.getElementById("raw-transcript-textarea").value.trim();
      if (!text) {
        showToast("Cole o texto do histórico ou plano de ensino antes de extrair.", "warning");
        return;
      }

      const defaultIES = document.getElementById("student-ies").value.trim() || "IES de Origem";
      const blockRe = /Disciplina\s*:\s*([^\n|]+)(?:\s*\|\s*CH\s*:\s*(\d+)\s*h?)?(?:\s*\|\s*Nota\s*:\s*([^\n|]+))?(?:\s*\|\s*Situa[çc][ãa]o\s*:\s*([^\n|]+))?\s*(?:Ementa\s*:\s*([\s\S]*?))?(?=\n\s*Disciplina\s*:|$)/gi;
      let m;
      let count = 0;

      while ((m = blockRe.exec(text)) !== null) {
        const name = m[1].trim();
        const ch = parseInt(m[2]) || 60;
        const grade = (m[3] || "7.5").trim();
        const status = (m[4] || "Aprovado").trim();
        const syllabus = (m[5] || name).trim();
        if (name && !appState.studentCourses.some(c => c.name.toLowerCase() === name.toLowerCase())) {
          addStudentCourse({ name, ies: defaultIES, ch, grade, status, syllabus });
          count++;
        }
      }

      if (count === 0) {
        const lines = text.split(/\n+/).map(l => l.trim()).filter(l => l.length > 5 && !l.startsWith("---"));
        for (const line of lines) {
          const lm = line.match(/^([A-Za-zÀ-ÿ0-9\s/()–-]+?)\s*[-–|;]\s*(\d{2,3})\s*h(?:oras)?\s*(?:[-–|;]\s*(.+))?$/i);
          if (lm) {
            const name = lm[1].trim();
            const ch = parseInt(lm[2]);
            const rest = (lm[3] || name).trim();
            const status = /retid|reprov/i.test(rest) ? "Retido / Reprovado" : (/cursand/i.test(rest) ? "Cursando" : "Aprovado");
            if (!appState.studentCourses.some(c => c.name.toLowerCase() === name.toLowerCase())) {
              addStudentCourse({ name, ies: defaultIES, ch, grade: status === "Aprovado" ? "7.5" : "4.0", status, syllabus: rest });
              count++;
            }
          }
        }
      }

      renderStudentCoursesTable();
      if (count > 0) {
        invalidateCurricularAnalysis();
        showToast(`${count} disciplina(s) extraída(s) com sucesso!`, "success");
      } else {
        showToast("Nenhuma nova disciplina estruturada identificada. Utilize o botão 'Adicionar Disciplina Manualmente'.", "warning");
      }
    }

    function addStudentCourse({ name, ies, ch, grade, status, syllabus }) {
      const id = "SC-" + Math.random().toString(36).substring(2, 9);
      const eligible = isCourseEligible(status);
      const rawTopics = splitSyllabusIntoTopics(id, syllabus || name);
      const topics = rawTopics.map(t => ({
        ...t,
        courseId: id,
        courseName: name.trim()
      }));

      appState.studentCourses.push({
        id,
        name: name.trim(),
        ies: (ies || "IES de Origem").trim(),
        ch: Number(ch) || 60,
        grade: String(grade || "—").trim(),
        status: (status || "Aprovado").trim(),
        eligible,
        syllabus: (syllabus || name).trim(),
        topics
      });
      invalidateCurricularAnalysis();
    }

    function renderStudentCoursesTable() {
      const tbody = document.getElementById("student-courses-tbody");
      const eligibleCount = appState.studentCourses.filter(c => c.eligible).length;
      const blockedCount = appState.studentCourses.length - eligibleCount;

      document.getElementById("step2-sub").textContent = `${eligibleCount} elegíveis • ${blockedCount} bloqueadas`;

      if (appState.studentCourses.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="7" class="py-8 text-center text-slate-400">
              Nenhuma disciplina cadastrada. Anexe documentos, cole o texto ou clique em <strong>"Carregar exemplo"</strong>.
            </td>
          </tr>`;
        return;
      }

      tbody.innerHTML = appState.studentCourses.map(c => {
        const rowBg = c.eligible ? "hover:bg-slate-50" : "bg-rose-50/70 hover:bg-rose-50";
        const statusBadge = c.eligible
          ? `<span class="inline-flex items-center gap-1 bg-emerald-100 text-emerald-800 font-bold px-2.5 py-1 rounded-full text-[11px]"><i class="fa-solid fa-circle-check"></i> ${c.status}</span>`
          : `<span class="inline-flex items-center gap-1 bg-rose-600 text-white font-bold px-2.5 py-1 rounded-full text-[11px]" title="Disciplina retida ou não concluída na origem — bloqueada para aproveitamento"><i class="fa-solid fa-ban"></i> INELEGÍVEL (${c.status})</span>`;

        return `
          <tr class="${rowBg} transition">
            <td class="py-3 px-4 font-bold ${c.eligible ? 'text-slate-900' : 'text-rose-900'}">${c.name}</td>
            <td class="py-3 px-4 text-xs text-slate-600">${c.ies}</td>
            <td class="py-3 px-4 text-center font-bold text-senai-navy">${c.ch}h</td>
            <td class="py-3 px-4 text-center font-bold ${c.eligible ? 'text-slate-800' : 'text-rose-700'}">${c.grade}</td>
            <td class="py-3 px-4 text-center">${statusBadge}</td>
            <td class="py-3 px-4 text-xs text-slate-600 leading-relaxed">${c.syllabus}</td>
            <td class="py-3 px-4 text-center whitespace-nowrap">
              <button onclick="openStudentCourseModal('${c.id}')" title="Editar" class="text-senai-blue hover:bg-blue-100 p-1.5 rounded-lg transition">
                <i class="fa-solid fa-pen-to-square"></i>
              </button>
              <button onclick="removeStudentCourse('${c.id}')" title="Remover" class="text-rose-600 hover:bg-rose-100 p-1.5 rounded-lg transition">
                <i class="fa-solid fa-trash"></i>
              </button>
            </td>
          </tr>
        `;
      }).join("");
    }

    function openStudentCourseModal(courseId = null) {
      const modal = document.getElementById("student-course-modal");
      modal.classList.remove("hidden");
      modal.classList.add("flex");

      if (courseId) {
        const c = appState.studentCourses.find(item => item.id === courseId);
        document.getElementById("sc-modal-title").textContent = "Editar Disciplina Cursada";
        document.getElementById("sc-edit-id").value = c.id;
        document.getElementById("sc-name").value = c.name;
        document.getElementById("sc-ies").value = c.ies;
        document.getElementById("sc-ch").value = c.ch;
        document.getElementById("sc-grade").value = c.grade;
        document.getElementById("sc-status").value = c.status;
        document.getElementById("sc-syllabus").value = c.syllabus;
      } else {
        document.getElementById("sc-modal-title").textContent = "Adicionar Disciplina Cursada na Origem";
        document.getElementById("sc-edit-id").value = "";
        document.getElementById("sc-name").value = "";
        document.getElementById("sc-ies").value = document.getElementById("student-ies").value.trim() || "IES de Origem";
        document.getElementById("sc-ch").value = "60";
        document.getElementById("sc-grade").value = "8.0";
        document.getElementById("sc-status").value = "Aprovado";
        document.getElementById("sc-syllabus").value = "";
      }
    }

    function closeStudentCourseModal() {
      const modal = document.getElementById("student-course-modal");
      modal.classList.add("hidden");
      modal.classList.remove("flex");
    }

    function saveStudentCourseModal() {
      const editId = document.getElementById("sc-edit-id").value;
      const name = document.getElementById("sc-name").value.trim();
      const ies = document.getElementById("sc-ies").value.trim();
      const ch = parseInt(document.getElementById("sc-ch").value);
      const grade = document.getElementById("sc-grade").value.trim();
      const status = document.getElementById("sc-status").value;
      const syllabus = document.getElementById("sc-syllabus").value.trim();

      if (!name || !ch || !syllabus) {
        showToast("Preencha o nome, carga horária e ementa da disciplina.", "warning");
        return;
      }

      if (editId) {
        const idx = appState.studentCourses.findIndex(c => c.id === editId);
        if (idx !== -1) {
          const eligible = isCourseEligible(status);
          const topics = splitSyllabusIntoTopics(editId, syllabus).map(t => ({
            ...t,
            courseId: editId,
            courseName: name
          }));
          appState.studentCourses[idx] = { id: editId, name, ies, ch, grade, status, eligible, syllabus, topics };
          invalidateCurricularAnalysis();
        }
        showToast("Disciplina atualizada!", "success");
      } else {
        addStudentCourse({ name, ies, ch, grade, status, syllabus });
        showToast("Disciplina adicionada!", "success");
      }

      closeStudentCourseModal();
      renderStudentCoursesTable();
      invalidateCurricularAnalysis();
    }

    function removeStudentCourse(courseId) {
      appState.studentCourses = appState.studentCourses.filter(c => c.id !== courseId);
      invalidateCurricularAnalysis();
      // Clean references in manualOverrides
      Object.values(appState.manualOverrides).forEach(ov => {
        ov.linkedCourseIds = ov.linkedCourseIds.filter(id => id !== courseId);
      });
      renderStudentCoursesTable();
      invalidateCurricularAnalysis();
      showToast("Disciplina removida.", "info");
    }

    function clearAllStudentData() {
      invalidateCurricularAnalysis();
      appState.studentCourses = [];
      appState.attachedFiles = [];
      appState.manualOverrides = {};
      appState.evaluations = {};
      document.getElementById("student-name").value = "";
      document.getElementById("student-ies").value = "";
      document.getElementById("student-course").value = "";
      document.getElementById("student-protocol").value = "";
      appState.student.protocol = "";
      document.getElementById("raw-transcript-textarea").value = "";
      renderAttachedFiles();
      renderStudentCoursesTable();
      updateManualCounterBadge();
      showToast("Todos os dados do aluno foram limpos.", "info");
    }

    // Realistic Example Case with 1:1 approvals, 2+ course merges, and Retido/Reprovado block
    function loadRealisticExample() {
      const iesName = "Universidade Federal de Goiás (UFG)";
      document.getElementById("student-name").value = "Lucas Henrique Oliveira Santos";
      document.getElementById("student-ies").value = iesName;
      document.getElementById("student-course").value = "Engenharia Mecânica (Transferência Externa)";
      document.getElementById("student-protocol").value = "PROTO-2026-1488";

      appState.studentCourses = [];
      appState.manualOverrides = {};
      invalidateCurricularAnalysis();

      const sampleList = [
        // Junção 1: Cálculo I (60h) + Cálculo II (60h) -> Cálculo Diferencial e Integral (80h no PPC 2025)
        {
          name: "Cálculo Diferencial e Integral I",
          ies: iesName,
          ch: 60,
          grade: "8.2",
          status: "Aprovado",
          syllabus: "Limites e continuidade de funções de uma variável real. Derivadas, regras de derivação, regra da cadeia e aplicações de derivadas (taxas relacionadas, máximos e mínimos, otimização)."
        },
        {
          name: "Cálculo Diferencial e Integral II",
          ies: iesName,
          ch: 60,
          grade: "7.6",
          status: "Aprovado",
          syllabus: "Integral indefinida e definida e Teorema Fundamental do Cálculo. Técnicas de integração e cálculo de áreas planas e volumes de revolução."
        },
        // Junção 2: Desenho Técnico I (40h) + Desenho Assistido por Computador CAD (40h) -> Expressão Gráfica (80h)
        {
          name: "Desenho Técnico Projetivo I",
          ies: iesName,
          ch: 40,
          grade: "8.8",
          status: "Aprovado",
          syllabus: "Desenho técnico projetivo segundo normas ABNT: projeções ortogonais (1º e 3º diedros), cortes, seções, cotagem, escalas e perspectivas."
        },
        {
          name: "Desenho Assistido por Computador (CAD)",
          ies: iesName,
          ch: 40,
          grade: "9.1",
          status: "Aprovado",
          syllabus: "Desenho auxiliado por computador (CAD 2D) e modelagem paramétrica 3D básica de peças mecânicas."
        },
        // Junção 3: Física I (60h) + Física II (60h) -> Física Geral e Experimental (80h)
        {
          name: "Física Geral I — Mecânica",
          ies: iesName,
          ch: 60,
          grade: "7.9",
          status: "Aprovado",
          syllabus: "Cinemática escalar e vetorial em uma, duas e três dimensões. Leis de Newton, dinâmica da partícula, trabalho, energia cinética e conservação de energia. Práticas experimentais em laboratório de física."
        },
        {
          name: "Física Geral II — Sistemas de Partículas e Rotações",
          ies: iesName,
          ch: 60,
          grade: "7.4",
          status: "Aprovado",
          syllabus: "Momento linear, impulso, colisões e dinâmica rotacional de corpos rígidos."
        },
        // Aprovação Direta 1:1 — Geometria Analítica (60h >= 40h)
        {
          name: "Geometria Analítica e Álgebra Vetorial",
          ies: iesName,
          ch: 60,
          grade: "8.5",
          status: "Aprovado",
          syllabus: "Vetores no R2 e R3, operações vetoriais, produtos escalar, vetorial e misto. Equações da reta e do plano, posições relativas, ângulos e distâncias. Estudo das cônicas e superfícies quádricas."
        },
        // Aprovação Direta 1:1 — Álgebra Linear (80h)
        {
          name: "Álgebra Linear",
          ies: iesName,
          ch: 80,
          grade: "7.8",
          status: "Aprovado",
          syllabus: "Sistemas lineares, matrizes e determinantes. Espaços vetoriais, dependência linear, bases e dimensão. Transformações lineares, núcleo, imagem, autovalores, autovetores e diagonalização."
        },
        // Aprovação Direta 1:1 — Algoritmos e Programação (80h)
        {
          name: "Algoritmos e Programação em Python",
          ies: iesName,
          ch: 80,
          grade: "9.4",
          status: "Aprovado",
          syllabus: "Lógica de programação, fluxogramas e tipos de dados. Estruturas condicionais e de repetição, funções, vetores e matrizes. Programação em Python/C++ voltada para resolução de problemas numéricos de engenharia."
        },
        // Aprovação Direta 1:1 — Mecânica Geral / Estática (80h)
        {
          name: "Mecânica Geral — Estática",
          ies: iesName,
          ch: 80,
          grade: "8.0",
          status: "Aprovado",
          syllabus: "Estática dos corpos rígidos: equilíbrio de partículas e corpos rígidos em 2D e 3D. Forças distribuídas, centroides e momentos de inércia de área. Análise de treliças, pórticos, máquinas, diagramas de esforços internos e atrito seco."
        },
        // Aprovação por Aproveitamento Anterior (40h)
        {
          name: "Metodologia Científica e Tecnológica",
          ies: iesName,
          ch: 40,
          grade: "8.9",
          status: "Aproveitamento",
          syllabus: "Método científico, tipos de pesquisa tecnológica e busca em bases científicas. Redação técnico-científica, elaboração de projetos de pesquisa/extensão e normalização ABNT."
        },
        // INDEFERIDA por CH insuficiente (Metrologia 40h vs 80h no PPC 2025 -> 50% CH < 75%)
        {
          name: "Metrologia Dimensional Básica",
          ies: iesName,
          ch: 40,
          grade: "7.5",
          status: "Aprovado",
          syllabus: "Vocabulário Internacional de Metrologia (VIM), SI, erros de medição, calibração e incerteza de medição. Paquímetros, micrômetros e relógios comparadores."
        },
        // BLOQUEADA POR REPROVAÇÃO 1: Resistência dos Materiais I (Retido / Reprovado)
        {
          name: "Resistência dos Materiais I",
          ies: iesName,
          ch: 80,
          grade: "4.1",
          status: "Retido / Reprovado",
          syllabus: "Tensão e deformação normal e de cisalhamento e Lei de Hooke. Solicitações axiais, torção de eixos circulares e flexão pura em vigas."
        },
        // BLOQUEADA POR REPROVAÇÃO 2: Termodinâmica Aplicada (Retido / Reprovado)
        {
          name: "Termodinâmica Aplicada",
          ies: iesName,
          ch: 80,
          grade: "3.8",
          status: "Retido / Reprovado",
          syllabus: "Propriedades das substâncias puras, Primeira Lei da Termodinâmica e Segunda Lei da Termodinâmica."
        }
      ];

      sampleList.forEach(item => addStudentCourse(item));
      renderStudentCoursesTable();
      invalidateCurricularAnalysis();
      showToast("Caso Exemplo Realista carregado (11 elegíveis, 2 junções automáticas e 2 retidas bloqueadas)!", "success");
    }

    // =========================================================================
    // 7. CORE ANALYSIS ENGINE WITH STRICT PERSISTENCE OF MANUAL OVERRIDES
    // =========================================================================
    function executeCurricularAnalysis(navigateToReport = false) {
      const protocol = document.getElementById("student-protocol").value.trim();
      if (!protocol) {
        showToast("Preencha o Nº Protocolo Acadêmico antes de executar a análise.", "warning");
        document.getElementById("student-protocol").focus();
        return;
      }
      if (appState.studentCourses.length === 0) {
        showToast("Adicione ou carregue pelo menos uma disciplina cursada pelo aluno antes de analisar.", "warning");
        return;
      }

      appState.student.name = document.getElementById("student-name").value.trim();
      appState.student.ies = document.getElementById("student-ies").value.trim();
      appState.student.course = document.getElementById("student-course").value.trim();
      appState.student.protocol = protocol;
      appState.analysisExecuted = true;

      recalculateAllPreservingManual();

      if (appState.currentStep === 3) {
        renderWorkbenchAll();
      }
      if (navigateToReport) {
        switchStep(4);
        showToast("Análise de Aproveitamento executada! Todas as movimentações manuais foram preservadas.", "success");
      }
    }

    function recalculateAllPreservingManual() {
      if (!appState.analysisExecuted) return;
      const ppc = PPC_MATRICES[appState.selectedPPC];
      const minKnowPct = parseInt(document.getElementById("min-knowledge-pct").value) || 75;
      const minChPct = parseInt(document.getElementById("min-ch-pct").value) || 75;
      const eligibleCourses = appState.studentCourses.filter(c => c.eligible);

      const newEvaluations = {};

      for (const ppcCourse of ppc.courses) {
        const manualOv = appState.manualOverrides[ppcCourse.id];

        // ---------------------------------------------------------------------
        // CASE A: COORDINATOR HAS A LOCKED MANUAL OVERRIDE FOR THIS UC
        // Preserve linkedCourses, remapped topics, and manual topic validations!
        // ---------------------------------------------------------------------
        if (manualOv && manualOv.locked) {
          const linkedCourses = eligibleCourses.filter(sc => manualOv.linkedCourseIds.includes(sc.id));
          const totalOriginCH = linkedCourses.reduce((sum, c) => sum + c.ch, 0);
          const chPct = ppcCourse.ch > 0 ? Math.round((totalOriginCH / ppcCourse.ch) * 100) : 0;

          let scoreSum = 0;
          const missingTopics = [];

          ppcCourse.topics.forEach(tTopic => {
            const tm = manualOv.topicMappings[tTopic.id] || { status: "NAO_ATENDIDO", mappedOriginTopics: [] };
            if (tm.status === "ATENDIDO") {
              scoreSum += 1.0;
            } else if (tm.status === "PARCIAL") {
              scoreSum += 0.5;
              missingTopics.push(`${tTopic.text} (Parcial)`);
            } else {
              missingTopics.push(tTopic.text);
            }
          });

          const knowledgePct = ppcCourse.topics.length > 0
            ? Math.round((scoreSum / ppcCourse.topics.length) * 100)
            : 0;

          const approved = linkedCourses.length > 0 && knowledgePct >= minKnowPct && chPct >= minChPct;
          const status = approved ? "DEFERIDO" : (linkedCourses.length > 0 || scoreSum > 0 ? "INDEFERIDO" : "NAO_CURSADA");

          let justification = "";
          if (approved) {
            justification = `[Ajuste Manual Validado] Deferido com ${linkedCourses.length} disciplina(s) vinculada(s) (${linkedCourses.map(c => c.name).join(" + ")}), atingindo ${knowledgePct}% de compatibilidade de conhecimentos e ${chPct}% da carga horária (${totalOriginCH}h/${ppcCourse.ch}h).`;
          } else {
            const reasons = [];
            if (knowledgePct < minKnowPct) reasons.push(`compatibilidade de conhecimentos de ${knowledgePct}% (mínimo exigido: ${minKnowPct}%)`);
            if (chPct < minChPct) reasons.push(`carga horária de ${totalOriginCH}h / ${ppcCourse.ch}h = ${chPct}% (mínimo exigido: ${minChPct}%)`);
            justification = `[Ajuste Manual Preservado] Indeferido: ${reasons.join(" e ")}.`;
          }

          newEvaluations[ppcCourse.id] = {
            ppcCourse,
            linkedCourses,
            totalOriginCH,
            chPct,
            knowledgePct,
            status,
            isManual: true,
            topicEvaluations: manualOv.topicMappings,
            justification,
            missingTopics
          };
          continue;
        }

        // ---------------------------------------------------------------------
        // CASE B: AUTOMATIC EVALUATION (ONLY FOR UCs WITHOUT MANUAL LOCK)
        // ---------------------------------------------------------------------
        const singles = eligibleCourses.map(sc => {
          const comp = computeCourseGroupCompatibility(ppcCourse, [sc]);
          const chPct = Math.round((sc.ch / ppcCourse.ch) * 100);
          return {
            courses: [sc],
            totalCH: sc.ch,
            chPct,
            knowledgePct: comp.knowledgePct,
            topicEvaluations: comp.topicEvaluations
          };
        }).sort((a, b) => b.knowledgePct - a.knowledgePct);

        let chosen = null;
        const bestSingle = singles[0];

        if (bestSingle && bestSingle.knowledgePct >= minKnowPct && bestSingle.chPct >= minChPct) {
          chosen = bestSingle;
        } else {
          // Try automatic combination of 2 or 3 eligible courses
          const topCands = singles.filter(s => s.knowledgePct >= 25).slice(0, 5).map(s => s.courses[0]);
          for (let i = 0; i < topCands.length; i++) {
            for (let j = i + 1; j < topCands.length; j++) {
              const pair = [topCands[i], topCands[j]];
              const comp = computeCourseGroupCompatibility(ppcCourse, pair);
              const totalCH = pair.reduce((s, c) => s + c.ch, 0);
              const chPct = Math.round((totalCH / ppcCourse.ch) * 100);
              if (comp.knowledgePct >= minKnowPct && chPct >= minChPct) {
                if (!chosen || comp.knowledgePct > chosen.knowledgePct) {
                  chosen = { courses: pair, totalCH, chPct, knowledgePct: comp.knowledgePct, topicEvaluations: comp.topicEvaluations };
                }
              }
            }
          }
          if (!chosen && topCands.length >= 3) {
            for (let i = 0; i < topCands.length; i++) {
              for (let j = i + 1; j < topCands.length; j++) {
                for (let k = j + 1; k < topCands.length; k++) {
                  const triple = [topCands[i], topCands[j], topCands[k]];
                  const comp = computeCourseGroupCompatibility(ppcCourse, triple);
                  const totalCH = triple.reduce((s, c) => s + c.ch, 0);
                  const chPct = Math.round((totalCH / ppcCourse.ch) * 100);
                  if (comp.knowledgePct >= minKnowPct && chPct >= minChPct) {
                    if (!chosen || comp.knowledgePct > chosen.knowledgePct) {
                      chosen = { courses: triple, totalCH, chPct, knowledgePct: comp.knowledgePct, topicEvaluations: comp.topicEvaluations };
                    }
                  }
                }
              }
            }
          }
        }

        if (!chosen && bestSingle && bestSingle.knowledgePct >= 30) {
          chosen = bestSingle;
        }

        if (chosen) {
          const approved = chosen.knowledgePct >= minKnowPct && chosen.chPct >= minChPct;
          const missingTopics = ppcCourse.topics
            .filter(t => (chosen.topicEvaluations[t.id]?.status || "NAO_ATENDIDO") !== "ATENDIDO")
            .map(t => t.text);

          let justification = "";
          if (approved) {
            justification = chosen.courses.length >= 2
              ? `Deferido por junção de ${chosen.courses.length} disciplinas (${chosen.courses.map(c => c.name).join(" + ")}), atingindo ${chosen.knowledgePct}% de aderência de conhecimentos e ${chosen.chPct}% da carga horária (${chosen.totalCH}h/${ppcCourse.ch}h).`
              : `Deferido por equivalência direta com "${chosen.courses[0].name}", apresentando ${chosen.knowledgePct}% de compatibilidade de conhecimentos e ${chosen.chPct}% da carga horária (${chosen.totalCH}h/${ppcCourse.ch}h).`;
          } else {
            const reasons = [];
            if (chosen.knowledgePct < minKnowPct) reasons.push(`compatibilidade de conhecimentos de ${chosen.knowledgePct}% (inferior ao mínimo de ${minKnowPct}%)`);
            if (chosen.chPct < minChPct) reasons.push(`carga horária cursada de ${chosen.totalCH}h, equivalendo a ${chosen.chPct}% de ${ppcCourse.ch}h (inferior ao mínimo de ${minChPct}%)`);
            justification = `Indeferido: A(s) disciplina(s) "${chosen.courses.map(c => c.name).join(" + ")}" apresentou(aram) ${reasons.join(" e ")}.`;
          }

          newEvaluations[ppcCourse.id] = {
            ppcCourse,
            linkedCourses: chosen.courses,
            totalOriginCH: chosen.totalCH,
            chPct: chosen.chPct,
            knowledgePct: chosen.knowledgePct,
            status: approved ? "DEFERIDO" : "INDEFERIDO",
            isManual: false,
            topicEvaluations: chosen.topicEvaluations,
            justification,
            missingTopics
          };
        } else {
          newEvaluations[ppcCourse.id] = {
            ppcCourse,
            linkedCourses: [],
            totalOriginCH: 0,
            chPct: 0,
            knowledgePct: 0,
            status: "NAO_CURSADA",
            isManual: false,
            topicEvaluations: {},
            justification: "Nenhuma disciplina aprovada equivalente identificada no histórico escolar apresentado.",
            missingTopics: ppcCourse.topics.map(t => t.text)
          };
        }
      }

      appState.evaluations = newEvaluations;
      updateManualCounterBadge();
      if (!isRestoringState && appState.activeStorageKey) {
        scheduleAutosave();
      }
    }

    function updateManualCounterBadge() {
      const lockedCount = Object.values(appState.manualOverrides).filter(o => o && o.locked).length;
      document.getElementById("manual-lock-counter").innerHTML = `<i class="fa-solid fa-lock mr-1"></i>${lockedCount} ajuste(s) manual(is) salvo(s)`;
      document.getElementById("step3-sub").textContent = `${lockedCount} ajuste(s) travado(s)`;
    }

    // =========================================================================
    // 8. ETAPA 3 — MESA DE CONFRONTO LADO A LADO & REMANEJAMENTO (3 COLUNAS)
    // =========================================================================
    function ensureManualOverrideInitialized(ucId) {
      if (!appState.manualOverrides[ucId]) {
        const currentEval = appState.evaluations[ucId];
        const ppc = PPC_MATRICES[appState.selectedPPC];
        const ppcCourse = ppc.courses.find(c => c.id === ucId);
        const topicMappings = {};

        ppcCourse.topics.forEach(t => {
          const existing = currentEval?.topicEvaluations?.[t.id];
          topicMappings[t.id] = {
            status: existing ? existing.status : "NAO_ATENDIDO",
            mappedOriginTopics: existing && existing.mappedOriginTopics ? [...existing.mappedOriginTopics] : []
          };
        });

        appState.manualOverrides[ucId] = {
          locked: true,
          linkedCourseIds: currentEval ? currentEval.linkedCourses.map(c => c.id) : [],
          topicMappings
        };
      } else {
        appState.manualOverrides[ucId].locked = true;
      }
      updateManualCounterBadge();
    }

    function selectWorkbenchUC(ucId) {
      appState.selectedWorkbenchUCId = ucId;
      renderWorkbenchAll();
    }

    function renderWorkbenchAll() {
      const ppc = PPC_MATRICES[appState.selectedPPC];
      if (!ppc.courses.some(c => c.id === appState.selectedWorkbenchUCId)) {
        appState.selectedWorkbenchUCId = ppc.courses[0].id;
      }
      renderWorkbenchUCList();
      renderWorkbenchColumns2And3();
    }

    function renderWorkbenchUCList() {
      const ppc = PPC_MATRICES[appState.selectedPPC];
      const search = document.getElementById("workbench-uc-search").value.toLowerCase().trim();
      const filter = document.getElementById("workbench-uc-filter").value;
      const listEl = document.getElementById("workbench-uc-list");

      const items = ppc.courses.filter(c => {
        const ev = appState.evaluations[c.id];
        const matchSearch = !search || c.name.toLowerCase().includes(search) || c.period.toLowerCase().includes(search);
        if (!matchSearch) return false;
        if (filter === "MATCHED") return ev && ev.linkedCourses.length > 0;
        if (filter === "MANUAL") return ev && ev.isManual;
        if (filter === "DEFERIDA") return ev && ev.status === "DEFERIDO";
        if (filter === "INDEFERIDA") return !ev || ev.status !== "DEFERIDO";
        return true;
      });

      listEl.innerHTML = items.map(c => {
        const ev = appState.evaluations[c.id];
        const isSelected = c.id === appState.selectedWorkbenchUCId;
        const isLocked = ev && ev.isManual;

        let statusPill = `<span class="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">${appState.analysisExecuted ? "Pendente" : "Aguardando análise"}</span>`;
        if (ev) {
          if (ev.status === "DEFERIDO") {
            statusPill = `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">Deferida (${ev.knowledgePct}%)</span>`;
          } else if (ev.status === "INDEFERIDO") {
            statusPill = `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">Indeferida (${ev.knowledgePct}%)</span>`;
          }
        }

        return `
          <div onclick="selectWorkbenchUC('${c.id}')" class="p-3 cursor-pointer transition ${isSelected ? 'bg-senai-sky border-l-4 border-senai-blue' : 'hover:bg-slate-50'}">
            <div class="flex items-center justify-between gap-1 mb-1">
              <span class="text-[10px] font-bold text-senai-blue uppercase">${c.period} • ${c.ch}h</span>
              <div class="flex items-center gap-1">
                ${isLocked ? `<span title="Ajuste Manual Salvo e Travado" class="bg-amber-100 text-amber-800 text-[10px] font-bold px-1.5 py-0.5 rounded border border-amber-300"><i class="fa-solid fa-lock"></i> Manual</span>` : ""}
                ${statusPill}
              </div>
            </div>
            <div class="text-xs font-bold text-slate-900 leading-snug">${c.name}</div>
            ${ev && ev.linkedCourses.length > 0 ? `<div class="text-[11px] text-slate-500 truncate mt-1"><i class="fa-solid fa-link mr-1 text-senai-blue"></i>${ev.linkedCourses.map(lc => lc.name).join(" + ")}</div>` : ""}
          </div>
        `;
      }).join("");
    }

    function renderWorkbenchColumns2And3() {
      const ppc = PPC_MATRICES[appState.selectedPPC];
      const ucId = appState.selectedWorkbenchUCId;
      const ppcCourse = ppc.courses.find(c => c.id === ucId);
      if (!appState.analysisExecuted) {
        document.getElementById("col3-selected-uc-header").innerHTML = `<div class="font-bold text-sm">${ppcCourse.period} — ${ppcCourse.name}</div>`;
        document.getElementById("col2-ch-badge").textContent = "Aguardando análise";
        document.getElementById("meter-ch-val").textContent = "—";
        document.getElementById("meter-know-val").textContent = "—";
        document.getElementById("meter-status-val").textContent = "Análise não executada";
        document.getElementById("workbench-origin-courses-selector").innerHTML = `<div class="text-xs text-slate-500 italic py-3">Execute a análise na Etapa 3 para visualizar as disciplinas relacionadas.</div>`;
        document.getElementById("workbench-origin-topics").innerHTML = `<div class="text-xs text-slate-500 italic py-3">Os conhecimentos da IES de origem serão exibidos após a execução da análise.</div>`;
        document.getElementById("workbench-target-topics").innerHTML = `<div class="text-xs text-slate-500 italic py-3">A análise da ementa oficial será exibida após clicar em “Executar Análise de Aproveitamento”.</div>`;
        const resetBtn = document.getElementById("btn-reset-uc-manual");
        if (resetBtn) resetBtn.classList.add("hidden");
        return;
      }
      const ev = appState.evaluations[ucId] || {
        ppcCourse,
        linkedCourses: [],
        totalOriginCH: 0,
        chPct: 0,
        knowledgePct: 0,
        status: "NAO_CURSADA",
        isManual: false,
        topicEvaluations: {}
      };

      const eligibleCourses = appState.studentCourses.filter(c => c.eligible);
      const linkedIds = new Set(ev.linkedCourses.map(c => c.id));

      // Header Column 3
      document.getElementById("col3-selected-uc-header").innerHTML = `
        <div class="flex items-center justify-between flex-wrap gap-1">
          <span class="font-bold text-sm sm:text-base">${ppcCourse.period} — ${ppcCourse.name}</span>
          <span class="bg-white/20 text-white text-xs font-bold px-2.5 py-0.5 rounded-full">CH Oficial: ${ppcCourse.ch}h</span>
        </div>
      `;

      // Reset manual button visibility
      const resetBtn = document.getElementById("btn-reset-uc-manual");
      if (ev.isManual) {
        resetBtn.classList.remove("hidden");
      } else {
        resetBtn.classList.add("hidden");
      }

      // Metrics Bar Column 3
      const minKnowPct = parseInt(document.getElementById("min-knowledge-pct").value) || 75;
      const minChPct = parseInt(document.getElementById("min-ch-pct").value) || 75;

      document.getElementById("col2-ch-badge").textContent = `CH Somada: ${ev.totalOriginCH}h (${ev.chPct}%)`;
      document.getElementById("meter-ch-val").innerHTML = `<span class="${ev.chPct >= minChPct ? 'text-emerald-700' : 'text-rose-600'}">${ev.totalOriginCH}h / ${ppcCourse.ch}h (${ev.chPct}%)</span>`;
      document.getElementById("meter-know-val").innerHTML = `<span class="${ev.knowledgePct >= minKnowPct ? 'text-emerald-700' : 'text-rose-600'}">${ev.knowledgePct}%</span>`;
      document.getElementById("meter-status-val").innerHTML = ev.status === "DEFERIDO"
        ? `<span class="bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">DEFERIDA</span>`
        : `<span class="bg-rose-100 text-rose-800 px-2 py-0.5 rounded-full">${ev.status === "INDEFERIDO" ? "INDEFERIDA" : "PENDENTE"}</span>`;

      // Column 2: Multi-Course Checkboxes (Juntar 2 ou mais disciplinas)
      const selectorContainer = document.getElementById("workbench-origin-courses-selector");
      if (eligibleCourses.length === 0) {
        selectorContainer.innerHTML = `<div class="text-xs text-slate-400 italic py-2">Nenhuma disciplina aprovada disponível. Carregue o histórico na Etapa 2.</div>`;
      } else {
        selectorContainer.innerHTML = eligibleCourses.map(sc => `
          <label class="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border ${linkedIds.has(sc.id) ? 'border-senai-blue bg-blue-50/40' : 'border-slate-200'} cursor-pointer text-xs hover:border-senai-blue transition">
            <div class="flex items-center gap-2 truncate">
              <input type="checkbox" ${linkedIds.has(sc.id) ? "checked" : ""} onchange="toggleLinkedOriginCourse('${ucId}', '${sc.id}')" class="w-3.5 h-3.5 text-senai-blue rounded" />
              <span class="font-semibold text-slate-800 truncate">${sc.name}</span>
            </div>
            <span class="text-[11px] font-bold text-senai-navy shrink-0">${sc.ch}h</span>
          </label>
        `).join("");
      }

      // Column 2: Origin Knowledge Topics (Draggable cards)
      const originTopicsEl = document.getElementById("workbench-origin-topics");
      const linkedOriginTopics = ev.linkedCourses.flatMap(c => c.topics);

      if (linkedOriginTopics.length === 0) {
        originTopicsEl.innerHTML = `
          <div class="border-2 border-dashed border-slate-200 rounded-xl p-6 text-center text-xs text-slate-400">
            Marque uma ou mais disciplinas aprovadas acima para visualizar e arrastar seus tópicos de conhecimento para a ementa da Faculdade Ítalo Bologna.
          </div>`;
      } else {
        originTopicsEl.innerHTML = `
          <div class="text-[11px] font-bold uppercase text-slate-500 mb-1 flex items-center justify-between">
            <span>Tópicos das Disciplinas Vinculadas (${linkedOriginTopics.length})</span>
            <span class="text-senai-blue"><i class="fa-solid fa-hand-pointer mr-1"></i>Arraste ou clique em Remanejar</span>
          </div>
          ${linkedOriginTopics.map(ot => `
            <div draggable="true"
                 ondragstart="handleTopicDragStart(event, '${ot.id}', '${ot.courseId}')"
                 class="bg-slate-50 hover:bg-senai-sky/60 border border-slate-200 hover:border-senai-blue rounded-xl p-2.5 cursor-grab active:cursor-grabbing transition shadow-2xs">
              <div class="flex items-center justify-between gap-2 mb-1">
                <span class="text-[10px] font-bold text-senai-blue bg-blue-100/70 px-2 py-0.5 rounded truncate">${ot.courseName}</span>
                <button onclick="openRemapModal('${ot.id}', '${ot.courseId}')" class="text-[11px] font-semibold text-slate-700 hover:text-senai-blue bg-white px-2 py-0.5 rounded border border-slate-300 shrink-0" title="Vincular ou remanejar este tópico">
                  <i class="fa-solid fa-right-left mr-1"></i>Remanejar
                </button>
              </div>
              <div class="text-xs text-slate-800 leading-snug">${ot.text}</div>
            </div>
          `).join("")}
        `;
      }

      // Column 3: Official Target Knowledge Topics (Drop Zones + Manual Validation Toggle)
      const targetTopicsEl = document.getElementById("workbench-target-topics");
      targetTopicsEl.innerHTML = ppcCourse.topics.map((tt, idx) => {
        const tEval = ev.topicEvaluations?.[tt.id] || { status: "NAO_ATENDIDO", mappedOriginTopics: [] };
        const statusStyles = {
          "ATENDIDO": {
            card: "border-emerald-300 bg-emerald-50/40",
            badge: "bg-emerald-600 text-white",
            label: "Atendido (100%)"
          },
          "PARCIAL": {
            card: "border-amber-300 bg-amber-50/40",
            badge: "bg-amber-500 text-white",
            label: "Parcial (50%)"
          },
          "NAO_ATENDIDO": {
            card: "border-slate-200 bg-white",
            badge: "bg-slate-200 text-slate-700",
            label: "Não Atendido (0%)"
          }
        };
        const st = statusStyles[tEval.status] || statusStyles.NAO_ATENDIDO;

        const mappedHtml = (tEval.mappedOriginTopics && tEval.mappedOriginTopics.length > 0)
          ? `<div class="mt-2 space-y-1">
              ${tEval.mappedOriginTopics.map(mot => `
                <div class="flex items-center justify-between gap-2 bg-white border border-blue-200 rounded-lg px-2.5 py-1.5 text-[11px]">
                  <div class="truncate">
                    <span class="font-bold text-senai-blue">[${mot.originCourseName}]</span>
                    <span class="text-slate-700"> ${mot.text}</span>
                  </div>
                  <button onclick="removeMappedOriginTopic('${ucId}', '${tt.id}', '${mot.originTopicId}')" class="text-rose-500 hover:text-rose-700 shrink-0" title="Desvincular tópico">
                    <i class="fa-solid fa-xmark"></i>
                  </button>
                </div>
              `).join("")}
            </div>`
          : `<div class="mt-1.5 text-[11px] text-slate-400 italic border border-dashed border-slate-200 rounded-lg px-2.5 py-1.5 text-center">
              Arraste aqui um tópico de conhecimento da IES de origem ou clique no status ao lado para validar manualmente
            </div>`;

        return `
          <div ondragover="handleTopicDragOver(event)"
               ondragleave="handleTopicDragLeave(event)"
               ondrop="handleTopicDrop(event, '${ucId}', '${tt.id}')"
               class="border-2 ${st.card} rounded-xl p-3 transition">
            <div class="flex items-start justify-between gap-2">
              <div class="text-xs font-bold text-slate-900 leading-snug">
                <span class="text-senai-blue mr-1">${idx + 1}.</span>${tt.text}
              </div>
              <button onclick="cycleTargetTopicStatus('${ucId}', '${tt.id}')" class="${st.badge} text-[10px] font-bold px-2.5 py-1 rounded-full shrink-0 shadow-2xs hover:opacity-90 transition" title="Clique para alternar: Atendido / Parcial / Não Atendido">
                ${st.label}
              </button>
            </div>
            ${mappedHtml}
          </div>
        `;
      }).join("");
    }

    // Link / Unlink origin course in Step 3 (Junção de 2 ou mais disciplinas)
    function toggleLinkedOriginCourse(ucId, studentCourseId) {
      ensureManualOverrideInitialized(ucId);
      const ov = appState.manualOverrides[ucId];
      const exists = ov.linkedCourseIds.includes(studentCourseId);

      if (exists) {
        ov.linkedCourseIds = ov.linkedCourseIds.filter(id => id !== studentCourseId);
      } else {
        ov.linkedCourseIds.push(studentCourseId);
      }

      // Automatically re-evaluate topic suggestions from the newly linked courses while preserving explicit mappings
      const ppc = PPC_MATRICES[appState.selectedPPC];
      const ppcCourse = ppc.courses.find(c => c.id === ucId);
      const linkedCourses = appState.studentCourses.filter(sc => ov.linkedCourseIds.includes(sc.id));
      const autoComp = computeCourseGroupCompatibility(ppcCourse, linkedCourses);

      ppcCourse.topics.forEach(t => {
        const autoItem = autoComp.topicEvaluations[t.id];
        if (autoItem && autoItem.status === "ATENDIDO") {
          ov.topicMappings[t.id] = {
            status: "ATENDIDO",
            mappedOriginTopics: autoItem.mappedOriginTopics
          };
        } else if (!ov.topicMappings[t.id] || ov.topicMappings[t.id].mappedOriginTopics.length === 0) {
          ov.topicMappings[t.id] = {
            status: autoItem ? autoItem.status : "NAO_ATENDIDO",
            mappedOriginTopics: autoItem ? autoItem.mappedOriginTopics : []
          };
        }
      });

      recalculateAllPreservingManual();
      renderWorkbenchAll();
    }

    // Toggle individual target topic validation status manually
    function cycleTargetTopicStatus(ucId, targetTopicId) {
      ensureManualOverrideInitialized(ucId);
      const ov = appState.manualOverrides[ucId];
      const current = ov.topicMappings[targetTopicId]?.status || "NAO_ATENDIDO";
      const next = current === "NAO_ATENDIDO" ? "ATENDIDO" : (current === "ATENDIDO" ? "PARCIAL" : "NAO_ATENDIDO");

      if (!ov.topicMappings[targetTopicId]) {
        ov.topicMappings[targetTopicId] = { status: next, mappedOriginTopics: [] };
      } else {
        ov.topicMappings[targetTopicId].status = next;
      }

      recalculateAllPreservingManual();
      renderWorkbenchAll();
    }

    function removeMappedOriginTopic(ucId, targetTopicId, originTopicId) {
      ensureManualOverrideInitialized(ucId);
      const ov = appState.manualOverrides[ucId];
      const tm = ov.topicMappings[targetTopicId];
      if (tm) {
        tm.mappedOriginTopics = tm.mappedOriginTopics.filter(m => m.originTopicId !== originTopicId);
        if (tm.mappedOriginTopics.length === 0) {
          tm.status = "NAO_ATENDIDO";
        }
      }
      recalculateAllPreservingManual();
      renderWorkbenchAll();
    }

    function resetManualOverrideForCurrentUC() {
      const ucId = appState.selectedWorkbenchUCId;
      delete appState.manualOverrides[ucId];
      recalculateAllPreservingManual();
      renderWorkbenchAll();
      showToast("Ajustes manuais desta UC foram resetados para o cálculo automático.", "info");
    }

    // HTML5 Drag and Drop Handlers for Side-by-Side Knowledge Confrontation
    function handleTopicDragStart(event, originTopicId, originCourseId) {
      event.dataTransfer.setData("text/plain", JSON.stringify({ originTopicId, originCourseId }));
    }

    function handleTopicDragOver(event) {
      event.preventDefault();
      event.currentTarget.classList.add("drop-target-active");
    }

    function handleTopicDragLeave(event) {
      event.currentTarget.classList.remove("drop-target-active");
    }

    function handleTopicDrop(event, targetUcId, targetTopicId) {
      event.preventDefault();
      event.currentTarget.classList.remove("drop-target-active");
      try {
        const raw = event.dataTransfer.getData("text/plain");
        const { originTopicId, originCourseId } = JSON.parse(raw);
        assignOriginTopicToTarget(originCourseId, originTopicId, targetUcId, targetTopicId);
      } catch (e) {
        console.error(e);
      }
    }

    function assignOriginTopicToTarget(originCourseId, originTopicId, targetUcId, targetTopicId) {
      const originCourse = appState.studentCourses.find(c => c.id === originCourseId);
      if (!originCourse) return;
      const originTopic = originCourse.topics.find(t => t.id === originTopicId);
      if (!originTopic) return;

      ensureManualOverrideInitialized(targetUcId);
      const ov = appState.manualOverrides[targetUcId];

      // Ensure originCourseId is also linked to targetUcId so CH is summed properly
      if (!ov.linkedCourseIds.includes(originCourseId)) {
        ov.linkedCourseIds.push(originCourseId);
      }

      if (!ov.topicMappings[targetTopicId]) {
        ov.topicMappings[targetTopicId] = { status: "ATENDIDO", mappedOriginTopics: [] };
      }
      const tm = ov.topicMappings[targetTopicId];
      if (!tm.mappedOriginTopics.some(m => m.originTopicId === originTopicId)) {
        tm.mappedOriginTopics.push({
          originTopicId: originTopic.id,
          originCourseId: originCourse.id,
          originCourseName: originCourse.name,
          text: originTopic.text
        });
      }
      tm.status = "ATENDIDO";

      recalculateAllPreservingManual();
      if (targetUcId !== appState.selectedWorkbenchUCId) {
        appState.selectedWorkbenchUCId = targetUcId;
      }
      renderWorkbenchAll();
      showToast("Conhecimento vinculado e validado (ajuste manual salvo)!", "success");
    }

    // Drawer for pulling topics from ANY approved student course
    function toggleOriginPoolDrawer() {
      const drawer = document.getElementById("origin-pool-drawer");
      drawer.classList.toggle("hidden");
      if (!drawer.classList.contains("hidden")) {
        renderOriginPoolTopics();
      }
    }

    function renderOriginPoolTopics() {
      const q = document.getElementById("pool-topic-search").value.toLowerCase().trim();
      const eligible = appState.studentCourses.filter(c => c.eligible);
      const allTopics = eligible.flatMap(c => c.topics).filter(t =>
        !q || t.text.toLowerCase().includes(q) || t.courseName.toLowerCase().includes(q)
      );

      const list = document.getElementById("origin-pool-list");
      list.innerHTML = allTopics.slice(0, 30).map(t => `
        <div class="flex items-center justify-between gap-2 bg-white px-2 py-1 rounded border border-amber-200">
          <div class="truncate">
            <strong class="text-senai-navy">[${t.courseName}]</strong> ${t.text}
          </div>
          <button onclick="openRemapModal('${t.id}', '${t.courseId}')" class="text-[10px] font-bold bg-senai-blue text-white px-2 py-0.5 rounded shrink-0">
            Remanejar
          </button>
        </div>
      `).join("") || `<div class="text-slate-400 italic">Nenhum tópico encontrado.</div>`;
    }

    // Click-to-Remap Modal (Allows remapping to current UC or transferring to another UC)
    function openRemapModal(originTopicId, originCourseId) {
      const originCourse = appState.studentCourses.find(c => c.id === originCourseId);
      if (!originCourse) return;
      const originTopic = originCourse.topics.find(t => t.id === originTopicId);
      if (!originTopic) return;

      appState.remapContext = { originTopicId, originCourseId, originCourseName: originCourse.name, text: originTopic.text };
      document.getElementById("remap-source-preview").innerHTML = `
        <div class="font-bold text-senai-navy">${originCourse.name} (${originCourse.ch}h)</div>
        <div class="text-slate-700 mt-1">${originTopic.text}</div>
      `;

      const ppc = PPC_MATRICES[appState.selectedPPC];
      const ucSel = document.getElementById("remap-target-uc");
      ucSel.innerHTML = ppc.courses.map(c =>
        `<option value="${c.id}" ${c.id === appState.selectedWorkbenchUCId ? "selected" : ""}>${c.period} — ${c.name} (${c.ch}h)</option>`
      ).join("");

      populateRemapTargetTopics();
      const modal = document.getElementById("remap-topic-modal");
      modal.classList.remove("hidden");
      modal.classList.add("flex");
    }

    function populateRemapTargetTopics() {
      const targetUcId = document.getElementById("remap-target-uc").value;
      const ppc = PPC_MATRICES[appState.selectedPPC];
      const ppcCourse = ppc.courses.find(c => c.id === targetUcId);
      const topicSel = document.getElementById("remap-target-topic");
      topicSel.innerHTML = ppcCourse.topics.map((t, i) =>
        `<option value="${t.id}">${i + 1}. ${t.text}</option>`
      ).join("");
    }

    function closeRemapModal() {
      const modal = document.getElementById("remap-topic-modal");
      modal.classList.add("hidden");
      modal.classList.remove("flex");
    }

    function confirmRemapTopic() {
      if (!appState.remapContext) return;
      const targetUcId = document.getElementById("remap-target-uc").value;
      const targetTopicId = document.getElementById("remap-target-topic").value;
      assignOriginTopicToTarget(appState.remapContext.originCourseId, appState.remapContext.originTopicId, targetUcId, targetTopicId);
      closeRemapModal();
    }

    // =========================================================================
    // 9. ETAPA 4 — RELATÓRIO FINAL, JUSTIFICATIVAS & EXPORTAÇÃO (EXCEL/CSV/PDF)
    // =========================================================================
    function renderFinalReport() {
      const ppc = PPC_MATRICES[appState.selectedPPC];
      if (!appState.analysisExecuted) {
        ["kpi-deferred-count", "kpi-dispensed-ch", "kpi-completion-pct", "kpi-manual-count", "kpi-rejected-count"].forEach(id => {
          const el = document.getElementById(id); if (el) el.textContent = "—";
        });
        const tbody = document.getElementById("final-report-tbody");
        if (tbody) tbody.innerHTML = `<tr><td colspan="9" class="py-8 text-center text-slate-500">A análise ainda não foi executada. Volte à Etapa 3 e clique em “Executar Análise de Aproveitamento”.</td></tr>`;
        const bar = document.getElementById("kpi-completion-bar"); if (bar) bar.style.width = "0%";
        return;
      }

      const minKnowPct = parseInt(document.getElementById("min-knowledge-pct").value) || 75;
      const minChPct = parseInt(document.getElementById("min-ch-pct").value) || 75;

      document.getElementById("rep-min-know").textContent = minKnowPct;
      document.getElementById("rep-min-ch").textContent = minChPct;

      const nowStr = new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
      document.getElementById("print-date").textContent = `Emitido em: ${nowStr}`;
      document.getElementById("print-protocolo").textContent = `Protocolo: ${appState.student.protocol}`;

      document.getElementById("rep-student-name").textContent = appState.student.name || "Não informado";
      document.getElementById("rep-student-ies").textContent = `${appState.student.ies || "—"} (${appState.student.course || "—"})`;
      document.getElementById("rep-ppc-name").textContent = `${ppc.name} (${ppc.totalHours.toLocaleString("pt-BR")}h)`;
      document.getElementById("rep-protocol-criteria").textContent = `${appState.student.protocol} • Mín. ${minKnowPct}% Ementa / ${minChPct}% CH`;

      const evalList = ppc.courses.map(c => appState.evaluations[c.id]).filter(Boolean);
      const deferred = evalList.filter(e => e.status === "DEFERIDO");
      const rejectedAnalyzed = evalList.filter(e => e.status === "INDEFERIDO");
      const manualPreserved = evalList.filter(e => e.isManual);

      const dispensedCH = deferred.reduce((s, e) => s + e.ppcCourse.ch, 0);
      const remainingCH = ppc.totalHours - dispensedCH;
      const completionPct = ((dispensedCH / ppc.totalHours) * 100).toFixed(1);

      document.getElementById("kpi-deferred-count").textContent = deferred.length;
      document.getElementById("kpi-total-ucs").textContent = `de ${ppc.courses.length} UCs da matriz`;
      document.getElementById("kpi-dispensed-ch").textContent = `${dispensedCH}h`;
      document.getElementById("kpi-remaining-ch").textContent = `Restante a cursar: ${remainingCH}h`;
      document.getElementById("kpi-completion-pct").textContent = `${completionPct}%`;
      document.getElementById("kpi-completion-bar").style.width = `${Math.min(100, completionPct)}%`;
      document.getElementById("kpi-manual-count").textContent = manualPreserved.length;
      document.getElementById("kpi-rejected-count").textContent = rejectedAnalyzed.length;

      document.getElementById("step4-sub").textContent = `${deferred.length} deferidas (${dispensedCH}h)`;

      // Render Table
      const filter = document.getElementById("report-table-filter").value;
      const filtered = evalList.filter(e => {
        if (filter === "DEFERIDO") return e.status === "DEFERIDO";
        if (filter === "INDEFERIDO_ANALISADO") return e.status === "INDEFERIDO";
        if (filter === "MANUAL") return e.isManual;
        return true;
      });

      const tbody = document.getElementById("final-report-tbody");
      if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="9" class="py-6 text-center text-slate-400">Nenhum registro encontrado. Execute a análise após carregar o histórico do aluno.</td></tr>`;
      } else {
        tbody.innerHTML = filtered.map(e => {
          const originNames = e.linkedCourses.length > 0
            ? e.linkedCourses.map(c => `${c.name} (${c.ch}h)`).join(" + ")
            : `<span class="text-slate-400 italic">— Sem equivalente —</span>`;

          const decisionOrigin = e.isManual
            ? `<span class="bg-amber-100 text-amber-800 font-bold px-2 py-0.5 rounded text-[10px]"><i class="fa-solid fa-lock mr-1"></i>Ajuste Manual</span>`
            : `<span class="bg-slate-100 text-slate-600 font-semibold px-2 py-0.5 rounded text-[10px]">Automática</span>`;

          const statusBadge = e.status === "DEFERIDO"
            ? `<span class="bg-emerald-100 text-emerald-800 font-extrabold px-2.5 py-0.5 rounded-full text-[10px]">DEFERIDO</span>`
            : (e.status === "INDEFERIDO"
              ? `<span class="bg-rose-100 text-rose-800 font-extrabold px-2.5 py-0.5 rounded-full text-[10px]">INDEFERIDO</span>`
              : `<span class="bg-slate-100 text-slate-500 font-semibold px-2.5 py-0.5 rounded-full text-[10px]">NÃO CURSADA</span>`);

          return `
            <tr class="hover:bg-slate-50">
              <td class="py-2.5 px-3 font-semibold text-senai-blue whitespace-nowrap">${e.ppcCourse.period}</td>
              <td class="py-2.5 px-3 font-bold text-slate-900">${e.ppcCourse.name}</td>
              <td class="py-2.5 px-3 text-center font-bold">${e.ppcCourse.ch}h</td>
              <td class="py-2.5 px-3">${originNames}</td>
              <td class="py-2.5 px-3 text-center font-bold ${e.chPct >= minChPct ? 'text-emerald-700' : (e.totalOriginCH > 0 ? 'text-rose-600' : 'text-slate-400')}">
                ${e.totalOriginCH > 0 ? `${e.totalOriginCH}h (${e.chPct}%)` : "—"}
              </td>
              <td class="py-2.5 px-3 text-center font-bold ${e.knowledgePct >= minKnowPct ? 'text-emerald-700' : (e.knowledgePct > 0 ? 'text-rose-600' : 'text-slate-400')}">
                ${e.linkedCourses.length > 0 || e.knowledgePct > 0 ? `${e.knowledgePct}%` : "—"}
              </td>
              <td class="py-2.5 px-3 text-center">${decisionOrigin}</td>
              <td class="py-2.5 px-3 text-center">${statusBadge}</td>
              <td class="py-2.5 px-3 text-slate-600 leading-relaxed">${e.justification}</td>
            </tr>
          `;
        }).join("");
      }

      // Render Rejected Technical Justifications Cards
      const rejContainer = document.getElementById("rejected-justifications-cards");
      if (rejectedAnalyzed.length === 0) {
        rejContainer.innerHTML = `<div class="text-xs text-slate-500 bg-slate-50 p-4 rounded-xl border border-slate-200">Nenhuma unidade curricular analisada foi indeferida.</div>`;
      } else {
        rejContainer.innerHTML = rejectedAnalyzed.map(e => `
          <div class="border border-rose-200 bg-rose-50/40 rounded-xl p-4">
            <div class="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <div class="font-bold text-sm text-slate-900">
                <span class="text-senai-blue">${e.ppcCourse.period}</span> — ${e.ppcCourse.name} (${e.ppcCourse.ch}h)
              </div>
              <span class="bg-rose-600 text-white text-[10px] font-bold px-2.5 py-0.5 rounded-full">INDEFERIDO</span>
            </div>
            <p class="text-xs text-slate-700"><strong>Parecer Técnico:</strong> ${e.justification}</p>
            ${e.missingTopics && e.missingTopics.length > 0 ? `
              <div class="mt-2 text-xs">
                <strong class="text-rose-800">Conhecimentos da Ementa Oficial (Ítalo Bologna) não contemplados ou insuficientes:</strong>
                <ul class="list-disc list-inside mt-1 text-slate-600 space-y-0.5">
                  ${e.missingTopics.map(t => `<li>${t}</li>`).join("")}
                </ul>
              </div>
            ` : ""}
          </div>
        `).join("");
      }
    }

    function exportReportToExcel() {
      const ppc = PPC_MATRICES[appState.selectedPPC];
      const evalList = ppc.courses.map(c => appState.evaluations[c.id]).filter(Boolean);
      if (evalList.length === 0) {
        showToast("Execute a análise antes de exportar.", "warning");
        return;
      }

      // Sheet 1: Parecer_Aproveitamento
      const sheet1Rows = evalList.map(e => ({
        "Protocolo": appState.student.protocol,
        "Aluno": appState.student.name,
        "IES_Origem": appState.student.ies,
        "PPC_Destino": ppc.name,
        "Codigo_UC": e.ppcCourse.code,
        "Etapa": e.ppcCourse.period,
        "Unidade_Curricular_Italo_Bologna": e.ppcCourse.name,
        "CH_Oficial": e.ppcCourse.ch,
        "Disciplinas_Origem_Agrupadas": e.linkedCourses.map(c => `${c.name} (${c.ch}h)`).join(" + ") || "Nenhuma",
        "CH_Origem_Somada": e.totalOriginCH,
        "Percentual_CH": `${e.chPct}%`,
        "Compatibilidade_Conhecimentos": `${e.knowledgePct}%`,
        "Origem_Decisao": e.isManual ? "Ajuste Manual Preservado" : "Automática",
        "Parecer_Final": e.status,
        "Justificativa_Tecnica": e.justification
      }));

      // Sheet 2: Confronto_Conhecimentos
      const sheet2Rows = [];
      evalList.forEach(e => {
        e.ppcCourse.topics.forEach((t, idx) => {
          const te = e.topicEvaluations?.[t.id];
          sheet2Rows.push({
            "UC_Italo_Bologna": e.ppcCourse.name,
            "Item": idx + 1,
            "Conhecimento_Exigido_PPC": t.text,
            "Status_Validacao": te ? te.status : "NAO_ATENDIDO",
            "Conhecimentos_Origem_Mapeados": te && te.mappedOriginTopics ? te.mappedOriginTopics.map(m => `[${m.originCourseName}] ${m.text}`).join(" | ") : ""
          });
        });
      });

      // Sheet 3: Historico_Aluno
      const sheet3Rows = appState.studentCourses.map(sc => ({
        "Disciplina_Origem": sc.name,
        "IES_Origem": sc.ies,
        "Carga_Horaria": sc.ch,
        "Nota": sc.grade,
        "Situacao_Academica": sc.status,
        "Elegivel_Analise": sc.eligible ? "SIM" : "NÃO (Bloqueada)",
        "Ementa": sc.syllabus
      }));

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet1Rows), "Parecer_Aproveitamento");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet2Rows), "Confronto_Conhecimentos");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet3Rows), "Historico_Aluno");

      XLSX.writeFile(wb, `Analise_Curricular_${appState.student.protocol}_PPC${appState.selectedPPC}.xlsx`);
      showToast("Planilha Excel (.xlsx) com 3 abas exportada com sucesso!", "success");
    }

    function exportReportToCSV() {
      const ppc = PPC_MATRICES[appState.selectedPPC];
      const evalList = ppc.courses.map(c => appState.evaluations[c.id]).filter(Boolean);
      if (evalList.length === 0) {
        showToast("Execute a análise antes de exportar.", "warning");
        return;
      }

      const headers = ["Protocolo", "Aluno", "PPC", "Etapa", "UC_Italo_Bologna", "CH_Oficial", "Disciplinas_Origem", "CH_Origem", "Pct_CH", "Pct_Conhecimentos", "Origem_Decisao", "Parecer_Final", "Justificativa"];
      const lines = [headers.join(";")];

      evalList.forEach(e => {
        lines.push([
          appState.student.protocol,
          `"${appState.student.name}"`,
          `"${ppc.name}"`,
          `"${e.ppcCourse.period}"`,
          `"${e.ppcCourse.name}"`,
          e.ppcCourse.ch,
          `"${e.linkedCourses.map(c => `${c.name} (${c.ch}h)`).join(" + ") || "Nenhuma"}"`,
          e.totalOriginCH,
          `${e.chPct}%`,
          `${e.knowledgePct}%`,
          e.isManual ? "Manual" : "Automatica",
          e.status,
          `"${e.justification.replace(/"/g, "'")}"`
        ].join(";"));
      });

      const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Parecer_${appState.student.protocol}_PPC${appState.selectedPPC}.csv`;
      a.click();
      showToast("Arquivo CSV exportado com sucesso!", "success");
    }

    function printOfficialPDF() {
      renderFinalReport();
      const ppc = PPC_MATRICES[appState.selectedPPC];
      const evalList = ppc.courses.map(c => appState.evaluations[c.id]).filter(Boolean);

      if (evalList.length === 0) {
        showToast("Execute a análise antes de gerar o PDF Oficial.", "warning");
        return;
      }

      if (!window.jspdf || !window.jspdf.jsPDF) {
        showToast("Biblioteca PDF ainda carregando. Aguarde 2 segundos e clique novamente.", "warning");
        return;
      }

      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      const minKnowPct = parseInt(document.getElementById("min-knowledge-pct").value) || 75;
      const minChPct = parseInt(document.getElementById("min-ch-pct").value) || 75;
      const nowStr = new Date().toLocaleDateString("pt-BR", {
        day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit"
      });

      // Cabeçalho Institucional SENAI Ítalo Bologna
      doc.setFillColor(0, 56, 101);
      doc.rect(14, 12, 269, 20, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      doc.text("SENAI | Faculdade SENAI Ítalo Bologna", 18, 20);
      doc.setFontSize(9.5);
      doc.setFont("helvetica", "normal");
      doc.text("Parecer Técnico Oficial de Análise Curricular e Aproveitamento de Estudos — Engenharia Mecânica", 18, 26.5);
      doc.setFont("helvetica", "bold");
      doc.text(`Protocolo: ${appState.student.protocol}`, 279, 20, { align: "right" });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.text(`Emitido em: ${nowStr}`, 279, 26.5, { align: "right" });

      // Identificação do Processo e Indicadores
      const deferred = evalList.filter(e => e.status === "DEFERIDO");
      const rejectedAnalyzed = evalList.filter(e => e.status === "INDEFERIDO");
      const dispensedCH = deferred.reduce((s, e) => s + e.ppcCourse.ch, 0);
      const completionPct = ((dispensedCH / ppc.totalHours) * 100).toFixed(1);

      doc.setTextColor(30, 41, 59);
      doc.setFontSize(9);
      doc.setFont("helvetica", "bold");
      doc.text(`Requerente: ${appState.student.name || "Não informado"}`, 14, 39);
      doc.text(`IES / Curso Origem: ${appState.student.ies || "—"} (${appState.student.course || "—"})`, 14, 44.5);
      doc.text(`Matriz Destino: ${ppc.name} (${ppc.totalHours.toLocaleString("pt-BR")}h) | Critérios: >=${minKnowPct}% Ementa e >=${minChPct}% CH`, 14, 50);
      doc.setTextColor(0, 92, 169);
      doc.text(`Resumo: ${deferred.length} UCs Deferidas | Carga Horária Aproveitada: ${dispensedCH}h (${completionPct}% do PPC) | Restante a cursar: ${ppc.totalHours - dispensedCH}h`, 14, 55.5);

      // Quadro Geral do Parecer
      const tableRows = evalList.map(e => [
        e.ppcCourse.period,
        e.ppcCourse.name,
        `${e.ppcCourse.ch}h`,
        e.linkedCourses.length > 0 ? e.linkedCourses.map(c => `${c.name} (${c.ch}h)`).join(" + ") : "— Sem equivalente —",
        e.totalOriginCH > 0 ? `${e.totalOriginCH}h (${e.chPct}%)` : "—",
        (e.linkedCourses.length > 0 || e.knowledgePct > 0) ? `${e.knowledgePct}%` : "—",
        e.isManual ? "Manual" : "Automática",
        e.status === "NAO_CURSADA" ? "NÃO CURSADA" : e.status,
        e.justification
      ]);

      doc.autoTable({
        startY: 60,
        head: [["Etapa", "UC Ítalo Bologna", "CH", "Disciplina(s) de Origem", "CH Origem", "% Ementa", "Origem", "Parecer", "Justificativa Técnica"]],
        body: tableRows,
        theme: "grid",
        styles: { fontSize: 7.2, cellPadding: 2, overflow: "linebreak", textColor: [30, 41, 59] },
        headStyles: { fillColor: [0, 56, 101], textColor: 255, fontStyle: "bold" },
        columnStyles: {
          0: { cellWidth: 20 },
          1: { cellWidth: 42, fontStyle: "bold" },
          2: { cellWidth: 12, halign: "center" },
          3: { cellWidth: 46 },
          4: { cellWidth: 22, halign: "center" },
          5: { cellWidth: 16, halign: "center" },
          6: { cellWidth: 18, halign: "center" },
          7: { cellWidth: 22, halign: "center", fontStyle: "bold" },
          8: { cellWidth: "auto" }
        },
        didParseCell: function (data) {
          if (data.section === "body" && data.column.index === 7) {
            if (data.cell.raw === "DEFERIDO") data.cell.styles.textColor = [4, 120, 87];
            if (data.cell.raw === "INDEFERIDO") data.cell.styles.textColor = [190, 18, 60];
          }
        }
      });

      // Fundamentação Técnica das Indeferidas (se houver)
      if (rejectedAnalyzed.length > 0) {
        let curY = doc.lastAutoTable.finalY + 10;
        const pageHeight = doc.internal.pageSize.getHeight();
        if (curY > pageHeight - 35) {
          doc.addPage();
          curY = 20;
        }
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.setTextColor(159, 18, 57);
        doc.text("Fundamentação Técnica Detalhada — Disciplinas Indeferidas", 14, curY);

        const rejRows = rejectedAnalyzed.map(e => [
          `${e.ppcCourse.period} — ${e.ppcCourse.name} (${e.ppcCourse.ch}h)`,
          e.justification,
          (e.missingTopics && e.missingTopics.length > 0) ? e.missingTopics.join("; ") : "—"
        ]);

        doc.autoTable({
          startY: curY + 3,
          head: [["Unidade Curricular", "Parecer Técnico", "Conhecimentos Não Contemplados / Insuficientes"]],
          body: rejRows,
          theme: "grid",
          styles: { fontSize: 7.5, cellPadding: 2.2, overflow: "linebreak", textColor: [30, 41, 59] },
          headStyles: { fillColor: [159, 18, 57], textColor: 255, fontStyle: "bold" },
          columnStyles: {
            0: { cellWidth: 65, fontStyle: "bold" },
            1: { cellWidth: 95 },
            2: { cellWidth: "auto" }
          }
        });
      }

      // Bloco de Assinaturas ao final
      const finalY = doc.lastAutoTable.finalY + 18;
      const pageHeight = doc.internal.pageSize.getHeight();
      const sigY = finalY > pageHeight - 25 ? (doc.addPage(), 30) : finalY;

      doc.setDrawColor(100, 116, 139);
      doc.line(35, sigY, 125, sigY);
      doc.line(170, sigY, 260, sigY);
      doc.setFontSize(8.5);
      doc.setTextColor(30, 41, 59);
      doc.setFont("helvetica", "bold");
      doc.text("Coordenação do Curso de Engenharia Mecânica", 80, sigY + 5, { align: "center" });
      doc.text("Secretaria Acadêmica / Registro Escolar", 215, sigY + 5, { align: "center" });
      doc.setFont("helvetica", "normal");
      doc.text("Faculdade SENAI Ítalo Bologna", 80, sigY + 9.5, { align: "center" });
      doc.text("Faculdade SENAI Ítalo Bologna — Goiânia/GO", 215, sigY + 9.5, { align: "center" });

      doc.save(`Parecer_Oficial_${appState.student.protocol}_PPC${appState.selectedPPC}.pdf`);
      showToast("PDF Oficial gerado e baixado com sucesso!", "success");
    }

    // =========================================================================
    // 9B. BASE DE DADOS EXCEL ACUMULADA (LOCALSTORAGE + MULTI-SHEET XLSX EXPORT)
    // =========================================================================
    const EXCEL_DB_STORAGE_KEY = "senai_italo_bologna_analises_db_v1";
    let excelDatabaseRecords = [];

    function loadExcelDatabaseFromStorage() {
      try {
        const raw = localStorage.getItem(EXCEL_DB_STORAGE_KEY);
        excelDatabaseRecords = raw ? JSON.parse(raw) : [];
      } catch (e) {
        excelDatabaseRecords = [];
      }
      updateDatabaseCounters();
    }

    function persistExcelDatabaseToStorage() {
      try {
        localStorage.setItem(EXCEL_DB_STORAGE_KEY, JSON.stringify(excelDatabaseRecords));
      } catch (e) {
        console.warn("LocalStorage quota warning:", e);
      }
      updateDatabaseCounters();
    }

    function updateDatabaseCounters() {
      const count = excelDatabaseRecords.length;
      const hEl = document.getElementById("header-db-count");
      const s4El = document.getElementById("step4-db-count");
      if (hEl) hEl.textContent = count;
      if (s4El) s4El.textContent = count;
    }

    function openExcelDatabaseModal() {
      renderExcelDatabaseModal();
      const modal = document.getElementById("excel-db-modal");
      modal.classList.remove("hidden");
      modal.classList.add("flex");
    }

    function closeExcelDatabaseModal() {
      const modal = document.getElementById("excel-db-modal");
      modal.classList.add("hidden");
      modal.classList.remove("flex");
    }

    function saveCurrentAnalysisToExcelDB(autoDownloadAfterSave = false) {
      syncInputsToState();
      const requiredStudentFields = [
        ["name", "Nome do aluno"], ["ies", "Instituição de ensino de origem"],
        ["course", "Curso de origem"], ["protocol", "Nº Protocolo Acadêmico"]
      ];
      for (const [field, label] of requiredStudentFields) {
        if (!String(appState.student[field] || "").trim()) {
          showToast(`Preencha o campo obrigatório: ${label}.`, "warning");
          return;
        }
      }
      if (!appState.analysisExecuted) {
        showToast("Execute a análise na Etapa 3 antes de gravar na base.", "warning");
        return;
      }
      if (appState.studentCourses.length === 0) {
        showToast("Carregue ou adicione as disciplinas do aluno antes de salvar na Base Excel.", "warning");
        return;
      }

      appState.student.name = document.getElementById("student-name").value.trim();
      appState.student.ies = document.getElementById("student-ies").value.trim();
      appState.student.course = document.getElementById("student-course").value.trim();
      appState.student.protocol = document.getElementById("student-protocol").value.trim();

      recalculateAllPreservingManual();

      const ppc = PPC_MATRICES[appState.selectedPPC];
      const evalList = ppc.courses.map(c => appState.evaluations[c.id]).filter(Boolean);
      const deferred = evalList.filter(e => e.status === "DEFERIDO");
      const rejected = evalList.filter(e => e.status === "INDEFERIDO");
      const manualCount = evalList.filter(e => e.isManual).length;
      const dispensedCH = deferred.reduce((s, e) => s + e.ppcCourse.ch, 0);
      const remainingCH = ppc.totalHours - dispensedCH;
      const completionPct = Number(((dispensedCH / ppc.totalHours) * 100).toFixed(1));
      const minKnowPct = parseInt(document.getElementById("min-knowledge-pct").value) || 75;
      const minChPct = parseInt(document.getElementById("min-ch-pct").value) || 75;

      const nowIso = new Date().toLocaleString("pt-BR", {
        day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit"
      });

      const record = {
        recordId: "DB-" + Date.now(),
        savedAt: nowIso,
        protocol: appState.student.protocol,
        studentName: appState.student.name,
        ies: appState.student.ies,
        originCourse: appState.student.course,
        ppcYear: appState.selectedPPC,
        ppcName: ppc.name,
        ppcTotalHours: ppc.totalHours,
        minKnowPct,
        minChPct,
        deferredCount: deferred.length,
        rejectedCount: rejected.length,
        manualAdjustmentsCount: manualCount,
        dispensedCH,
        remainingCH,
        completionPct,
        // Detailed UC evaluations for relational Excel fact table
        ucDetails: evalList.map(e => ({
          protocol: appState.student.protocol,
          studentName: appState.student.name,
          ies: appState.student.ies,
          ppcYear: appState.selectedPPC,
          ucCode: e.ppcCourse.code,
          period: e.ppcCourse.period,
          ucName: e.ppcCourse.name,
          ucCH: e.ppcCourse.ch,
          linkedOriginCourses: e.linkedCourses.map(c => `${c.name} (${c.ch}h)`).join(" + ") || "Nenhuma",
          originCH: e.totalOriginCH,
          chPct: e.chPct,
          knowledgePct: e.knowledgePct,
          decisionSource: e.isManual ? "Manual" : "Automática",
          status: e.status,
          justification: e.justification
        })),
        // Snapshot for reloading into UI later
        snapshot: {
          selectedPPC: appState.selectedPPC,
          student: { ...appState.student },
          studentCourses: JSON.parse(JSON.stringify(appState.studentCourses)),
          manualOverrides: JSON.parse(JSON.stringify(appState.manualOverrides))
        }
      };

      // Update if protocol already exists, else append
      const existingIdx = excelDatabaseRecords.findIndex(r => r.protocol === record.protocol && r.ppcYear === record.ppcYear);
      if (existingIdx !== -1) {
        excelDatabaseRecords[existingIdx] = record;
        showToast(`Protocolo ${record.protocol} atualizado na Base de Dados Excel!`, "success");
      } else {
        excelDatabaseRecords.push(record);
        showToast(`Protocolo ${record.protocol} salvo na Base de Dados Excel!`, "success");
      }

      persistExcelDatabaseToStorage();
      renderExcelDatabaseModal();

      if (autoDownloadAfterSave) {
        exportConsolidatedExcelDatabase();
      }
    }

    function renderExcelDatabaseModal() {
      const tbody = document.getElementById("excel-db-tbody");
      const totalProtocols = excelDatabaseRecords.length;
      const totalDeferred = excelDatabaseRecords.reduce((s, r) => s + (r.deferredCount || 0), 0);
      const totalCH = excelDatabaseRecords.reduce((s, r) => s + (r.dispensedCH || 0), 0);
      const avgPct = totalProtocols > 0
        ? (excelDatabaseRecords.reduce((s, r) => s + (r.completionPct || 0), 0) / totalProtocols).toFixed(1)
        : "0";

      document.getElementById("db-kpi-protocols").textContent = totalProtocols;
      document.getElementById("db-kpi-deferred").textContent = totalDeferred;
      document.getElementById("db-kpi-ch").textContent = `${totalCH.toLocaleString("pt-BR")}h`;
      document.getElementById("db-kpi-avg").textContent = `${avgPct}%`;

      if (totalProtocols === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="8" class="py-8 text-center text-slate-400">
              Nenhuma análise salva na base ainda. Clique em <strong>"Gravar Análise Atual na Base"</strong> para iniciar seu banco de dados Excel.
            </td>
          </tr>`;
        return;
      }

      tbody.innerHTML = excelDatabaseRecords.map((r, idx) => `
        <tr class="hover:bg-slate-50">
          <td class="py-2.5 px-3 text-slate-500 whitespace-nowrap">${r.savedAt}</td>
          <td class="py-2.5 px-3 font-mono font-bold text-senai-navy whitespace-nowrap">${r.protocol}</td>
          <td class="py-2.5 px-3 font-bold text-slate-800">${r.studentName}</td>
          <td class="py-2.5 px-3 text-slate-600">${r.ies}</td>
          <td class="py-2.5 px-3 font-semibold text-senai-blue whitespace-nowrap">PPC ${r.ppcYear}</td>
          <td class="py-2.5 px-3 text-center font-bold text-emerald-700">${r.deferredCount} UCs</td>
          <td class="py-2.5 px-3 text-center font-bold text-senai-navy">${r.dispensedCH}h (${r.completionPct}%)</td>
          <td class="py-2.5 px-3 text-center whitespace-nowrap">
            ${r.snapshot ? `<button onclick="restoreRecordFromExcelDB(${idx})" class="text-senai-blue hover:bg-blue-100 px-2 py-1 rounded text-[11px] font-bold mr-1" title="Reabrir esta análise na tela"><i class="fa-solid fa-folder-open"></i> Abrir</button>` : ""}
            <button onclick="deleteRecordFromExcelDB(${idx})" class="text-rose-600 hover:bg-rose-100 px-2 py-1 rounded text-[11px]" title="Excluir registro da base"><i class="fa-solid fa-trash"></i></button>
          </td>
        </tr>
      `).join("");
    }

    function restoreRecordFromExcelDB(idx) {
      const rec = excelDatabaseRecords[idx];
      if (!rec || !rec.snapshot) return;

      document.getElementById("global-ppc-select").value = rec.snapshot.selectedPPC;
      handlePPCChange();

      appState.student = { ...rec.snapshot.student };
      document.getElementById("student-name").value = appState.student.name;
      document.getElementById("student-ies").value = appState.student.ies;
      document.getElementById("student-course").value = appState.student.course;
      document.getElementById("student-protocol").value = appState.student.protocol;

      appState.studentCourses = JSON.parse(JSON.stringify(rec.snapshot.studentCourses));
      appState.manualOverrides = JSON.parse(JSON.stringify(rec.snapshot.manualOverrides));

      renderStudentCoursesTable();
      recalculateAllPreservingManual();
      closeExcelDatabaseModal();
      switchStep(4);
      showToast(`Análise do protocolo ${rec.protocol} reaberta com sucesso!`, "success");
    }

    function deleteRecordFromExcelDB(idx) {
      excelDatabaseRecords.splice(idx, 1);
      persistExcelDatabaseToStorage();
      renderExcelDatabaseModal();
      showToast("Registro removido da base.", "info");
    }

    function clearExcelDatabase() {
      if (excelDatabaseRecords.length === 0) return;
      excelDatabaseRecords = [];
      persistExcelDatabaseToStorage();
      renderExcelDatabaseModal();
      showToast("Base de dados limpa.", "info");
    }

    function exportConsolidatedExcelDatabase() {
      if (excelDatabaseRecords.length === 0) {
        showToast("Salve pelo menos uma análise na base antes de baixar o Excel.", "warning");
        return;
      }

      // Aba 1: Consolidado_Protocolos (Tabela Fato de Processos / KPIs)
      const tab1 = excelDatabaseRecords.map(r => ({
        "Data_Registro": r.savedAt,
        "Protocolo": r.protocol,
        "Aluno_Requerente": r.studentName,
        "IES_Origem": r.ies,
        "Curso_Origem": r.originCourse,
        "PPC_Destino": r.ppcName,
        "CH_Total_PPC": r.ppcTotalHours,
        "Criterio_Min_Ementa_Pct": r.minKnowPct,
        "Criterio_Min_CH_Pct": r.minChPct,
        "UCs_Deferidas": r.deferredCount,
        "UCs_Indeferidas": r.rejectedCount,
        "Ajustes_Manuais_Preservados": r.manualAdjustmentsCount,
        "CH_Aproveitada": r.dispensedCH,
        "CH_Restante_Cursar": r.remainingCH,
        "Percentual_Integralizacao": r.completionPct
      }));

      // Aba 2: Base_Detalhada_UCs (Granularidade por UC para Tabelas Dinâmicas / Power BI)
      const tab2 = [];
      excelDatabaseRecords.forEach(r => {
        (r.ucDetails || []).forEach(u => {
          tab2.push({
            "Data_Registro": r.savedAt,
            "Protocolo": u.protocol,
            "Aluno_Requerente": u.studentName,
            "IES_Origem": u.ies,
            "PPC_Ano": u.ppcYear,
            "Codigo_UC": u.ucCode,
            "Etapa": u.period,
            "Unidade_Curricular_Italo_Bologna": u.ucName,
            "CH_Oficial": u.ucCH,
            "Disciplinas_Origem_Vinculadas": u.linkedOriginCourses,
            "CH_Origem": u.originCH,
            "Pct_CH": u.chPct,
            "Pct_Ementa": u.knowledgePct,
            "Origem_Decisao": u.decisionSource,
            "Parecer_Final": u.status,
            "Justificativa_Tecnica": u.justification
          });
        });
      });

      // Aba 3: Indicadores_Por_IES (Agrupamento Analítico)
      const iesMap = {};
      excelDatabaseRecords.forEach(r => {
        if (!iesMap[r.ies]) {
          iesMap[r.ies] = { ies: r.ies, processos: 0, totalDeferidas: 0, totalCH: 0, somaPct: 0 };
        }
        iesMap[r.ies].processos += 1;
        iesMap[r.ies].totalDeferidas += r.deferredCount;
        iesMap[r.ies].totalCH += r.dispensedCH;
        iesMap[r.ies].somaPct += r.completionPct;
      });
      const tab3 = Object.values(iesMap).map(item => ({
        "IES_Origem": item.ies,
        "Qtd_Processos_Analisados": item.processos,
        "Total_UCs_Deferidas": item.totalDeferidas,
        "Media_UCs_Deferidas_Por_Aluno": Number((item.totalDeferidas / item.processos).toFixed(1)),
        "Total_CH_Aproveitada": item.totalCH,
        "Media_Integralizacao_Pct": Number((item.somaPct / item.processos).toFixed(1))
      }));

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(tab1), "Consolidado_Protocolos");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(tab2), "Base_Detalhada_UCs");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(tab3), "Indicadores_Por_IES");

      const dateSlug = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(wb, `Base_Dados_Aproveitamento_SENAI_Italo_Bologna_${dateSlug}.xlsx`);
      showToast("Base de Dados Excel (.xlsx) consolidada baixada com sucesso!", "success");
    }

    async function importExistingExcelDatabase(event) {
      const file = event.target.files[0];
      if (!file) return;
      try {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: "array" });
        const ws1 = wb.Sheets["Consolidado_Protocolos"] || wb.Sheets[wb.SheetNames[0]];
        const rows1 = XLSX.utils.sheet_to_json(ws1);
        const ws2 = wb.Sheets["Base_Detalhada_UCs"];
        const rows2 = ws2 ? XLSX.utils.sheet_to_json(ws2) : [];

        let imported = 0;
        rows1.forEach(r => {
          const protocol = String(r["Protocolo"] || "").trim();
          if (!protocol) return;
          const ppcYear = String(r["PPC_Destino"] || "").includes("2019") ? "2019" : "2025";
          const ucDetails = rows2
            .filter(u => String(u["Protocolo"] || "").trim() === protocol)
            .map(u => ({
              protocol,
              studentName: u["Aluno_Requerente"] || r["Aluno_Requerente"],
              ies: u["IES_Origem"] || r["IES_Origem"],
              ppcYear: String(u["PPC_Ano"] || ppcYear),
              ucCode: u["Codigo_UC"] || "",
              period: u["Etapa"] || "",
              ucName: u["Unidade_Curricular_Italo_Bologna"] || "",
              ucCH: Number(u["CH_Oficial"] || 0),
              linkedOriginCourses: u["Disciplinas_Origem_Vinculadas"] || "",
              originCH: Number(u["CH_Origem"] || 0),
              chPct: Number(u["Pct_CH"] || 0),
              knowledgePct: Number(u["Pct_Ementa"] || 0),
              decisionSource: u["Origem_Decisao"] || "Automática",
              status: u["Parecer_Final"] || "",
              justification: u["Justificativa_Tecnica"] || ""
            }));

          const rec = {
            recordId: "DB-IMP-" + Math.random().toString(36).slice(2, 8),
            savedAt: r["Data_Registro"] || new Date().toLocaleDateString("pt-BR"),
            protocol,
            studentName: r["Aluno_Requerente"] || "Aluno",
            ies: r["IES_Origem"] || "IES",
            originCourse: r["Curso_Origem"] || "Engenharia",
            ppcYear,
            ppcName: r["PPC_Destino"] || `PPC Engenharia Mecânica ${ppcYear}`,
            ppcTotalHours: Number(r["CH_Total_PPC"] || (ppcYear === "2019" ? 4100 : 3960)),
            minKnowPct: Number(r["Criterio_Min_Ementa_Pct"] || 75),
            minChPct: Number(r["Criterio_Min_CH_Pct"] || 75),
            deferredCount: Number(r["UCs_Deferidas"] || 0),
            rejectedCount: Number(r["UCs_Indeferidas"] || 0),
            manualAdjustmentsCount: Number(r["Ajustes_Manuais_Preservados"] || 0),
            dispensedCH: Number(r["CH_Aproveitada"] || 0),
            remainingCH: Number(r["CH_Restante_Cursar"] || 0),
            completionPct: Number(r["Percentual_Integralizacao"] || 0),
            ucDetails
          };

          const idx = excelDatabaseRecords.findIndex(x => x.protocol === protocol && x.ppcYear === ppcYear);
          if (idx !== -1) excelDatabaseRecords[idx] = rec;
          else excelDatabaseRecords.push(rec);
          imported++;
        });

        persistExcelDatabaseToStorage();
        renderExcelDatabaseModal();
        showToast(`${imported} protocolo(s) carregado(s) do arquivo Excel para a base!`, "success");
      } catch (err) {
        console.error(err);
        showToast("Erro ao ler o arquivo Excel informado.", "error");
      }
      event.target.value = "";
    }

    // =========================================================================
    // 10. AUTO-PERSISTENCE & MULTI-PROTOCOL SESSION MANAGER
    // =========================================================================
    let autosaveDebounceTimer = null;
    let isRestoringState = false;

    function getAllProtocolWorkspaces() {
      try {
        const raw = localStorage.getItem(PROTOCOL_WORKSPACES_KEY);
        return raw ? JSON.parse(raw) : {};
      } catch (e) {
        return {};
      }
    }

    function saveAllProtocolWorkspaces(map) {
      try {
        localStorage.setItem(PROTOCOL_WORKSPACES_KEY, JSON.stringify(map));
      } catch (e) {
        console.warn("Erro ao gravar protocolos no armazenamento local:", e);
      }
    }

    function buildProtocolStorageKey(protocolCode, ppcYear) {
      const cleanProto = (protocolCode || "NOVO-PROCESSO").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "_");
      return `${cleanProto}__PPC${ppcYear || "2025"}`;
    }

    function syncInputsToState() {
      const nameEl = document.getElementById("student-name");
      const iesEl = document.getElementById("student-ies");
      const courseEl = document.getElementById("student-course");
      const protoEl = document.getElementById("student-protocol");
      if (nameEl) appState.student.name = nameEl.value.trim();
      if (iesEl) appState.student.ies = iesEl.value.trim();
      if (courseEl) appState.student.course = courseEl.value.trim();
      if (protoEl) appState.student.protocol = protoEl.value.trim();
    }

    function recordProtocolAction(actionTitle, detailText = "", immediateSave = true) {
      if (isRestoringState) return;
      const now = new Date().toLocaleString("pt-BR", {
        day: "2-digit", month: "2-digit", year: "numeric",
        hour: "2-digit", minute: "2-digit", second: "2-digit"
      });
      appState.actionLog.unshift({
        timestamp: now,
        action: actionTitle,
        detail: detailText
      });
      if (appState.actionLog.length > 150) {
        appState.actionLog = appState.actionLog.slice(0, 150);
      }
      updateAuditLogCounter();
      // O histórico permanece em memória até o usuário clicar em "Salvar Análise".
      markAnalysisAsUnsaved();
    }

    function markAnalysisAsUnsaved() {
      window.analysisHasUnsavedChanges = true;
      const badge = document.getElementById("autosave-status-badge");
      if (badge && !isRestoringState) {
        badge.className = "inline-flex items-center gap-1.5 text-[11px] font-semibold bg-amber-500/20 text-amber-100 border border-amber-400/30 px-2.5 py-1 rounded-lg";
        badge.innerHTML = `<i class="fa-solid fa-circle-exclamation"></i> Alterações ainda não salvas`;
      }
    }

    function scheduleAutosave() {
      // Persistência automática desativada: nada é gravado até o salvamento manual.
      markAnalysisAsUnsaved();
    }

    function persistCurrentProtocolWorkspace(showNotification = false) {
      if (isRestoringState) return;
      syncInputsToState();

      const key = buildProtocolStorageKey(appState.student.protocol, appState.selectedPPC);
      const oldKey = appState.activeStorageKey;
      const workspaces = getAllProtocolWorkspaces();

      // If protocol code changed, remove old key if it was the same session
      if (oldKey && oldKey !== key && workspaces[oldKey]) {
        delete workspaces[oldKey];
      }

      appState.activeStorageKey = key;
      const minKnowPct = parseInt(document.getElementById("min-knowledge-pct")?.value) || 75;
      const minChPct = parseInt(document.getElementById("min-ch-pct")?.value) || 75;
      const rawTranscript = document.getElementById("raw-transcript-textarea")?.value || "";

      const nowStr = new Date().toLocaleString("pt-BR", {
        day: "2-digit", month: "2-digit", year: "numeric",
        hour: "2-digit", minute: "2-digit", second: "2-digit"
      });

      workspaces[key] = {
        storageKey: key,
        updatedAt: nowStr,
        selectedPPC: appState.selectedPPC,
        currentStep: appState.currentStep,
        selectedWorkbenchUCId: appState.selectedWorkbenchUCId,
        minKnowPct,
        minChPct,
        rawTranscript,
        student: { ...appState.student },
        attachedFiles: JSON.parse(JSON.stringify(appState.attachedFiles || [])),
        studentCourses: JSON.parse(JSON.stringify(appState.studentCourses || [])),
        manualOverrides: JSON.parse(JSON.stringify(appState.manualOverrides || {})),
        evaluations: JSON.parse(JSON.stringify(appState.evaluations || {})),
        analysisExecuted: Boolean(appState.analysisExecuted),
        actionLog: JSON.parse(JSON.stringify(appState.actionLog || []))
      };

      saveAllProtocolWorkspaces(workspaces);
      try {
        localStorage.setItem(ACTIVE_PROTOCOL_KEY_STORAGE, key);
      } catch (e) {}

      // Also keep Excel Database synchronized automatically when protocol has courses
      if (appState.studentCourses.length > 0) {
        syncProtocolToExcelDBSilently();
      }

      refreshSavedProtocolsDropdown();

      const badge = document.getElementById("autosave-status-badge");
      if (badge) {
        const timeOnly = nowStr.split(", ")[1] || nowStr;
        badge.innerHTML = `<i class="fa-solid fa-circle-check text-emerald-300"></i> Salvo automaticamente (${timeOnly})`;
      }

      if (workspaces[key]) {
        scheduleCloudSync(workspaces[key]);
      }

      if (showNotification) {
        showToast(`Protocolo ${appState.student.protocol} salvo no sistema e enviado para a Planilha Google!`, "success");
      }
    }

    function syncProtocolToExcelDBSilently() {
      if (appState.studentCourses.length === 0) return;
      const ppc = PPC_MATRICES[appState.selectedPPC];
      const evalList = ppc.courses.map(c => appState.evaluations[c.id]).filter(Boolean);
      if (evalList.length === 0) return;

      const deferred = evalList.filter(e => e.status === "DEFERIDO");
      const rejected = evalList.filter(e => e.status === "INDEFERIDO");
      const manualCount = evalList.filter(e => e.isManual).length;
      const dispensedCH = deferred.reduce((s, e) => s + e.ppcCourse.ch, 0);
      const remainingCH = ppc.totalHours - dispensedCH;
      const completionPct = Number(((dispensedCH / ppc.totalHours) * 100).toFixed(1));
      const minKnowPct = parseInt(document.getElementById("min-knowledge-pct")?.value) || 75;
      const minChPct = parseInt(document.getElementById("min-ch-pct")?.value) || 75;
      const nowIso = new Date().toLocaleString("pt-BR", {
        day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit"
      });

      const record = {
        recordId: "DB-" + buildProtocolStorageKey(appState.student.protocol, appState.selectedPPC),
        savedAt: nowIso,
        protocol: appState.student.protocol || "",
        studentName: appState.student.name || "Candidato Não Informado",
        ies: appState.student.ies || "IES de Origem",
        originCourse: appState.student.course || "Engenharia",
        ppcYear: appState.selectedPPC,
        ppcName: ppc.name,
        ppcTotalHours: ppc.totalHours,
        minKnowPct,
        minChPct,
        deferredCount: deferred.length,
        rejectedCount: rejected.length,
        manualAdjustmentsCount: manualCount,
        dispensedCH,
        remainingCH,
        completionPct,
        ucDetails: evalList.map(e => ({
          protocol: appState.student.protocol,
          studentName: appState.student.name,
          ies: appState.student.ies,
          ppcYear: appState.selectedPPC,
          ucCode: e.ppcCourse.code,
          period: e.ppcCourse.period,
          ucName: e.ppcCourse.name,
          ucCH: e.ppcCourse.ch,
          linkedOriginCourses: e.linkedCourses.map(c => `${c.name} (${c.ch}h)`).join(" + ") || "Nenhuma",
          originCH: e.totalOriginCH,
          chPct: e.chPct,
          knowledgePct: e.knowledgePct,
          decisionSource: e.isManual ? "Manual" : "Automática",
          status: e.status,
          justification: e.justification
        })),
        snapshot: {
          selectedPPC: appState.selectedPPC,
          student: { ...appState.student },
          studentCourses: JSON.parse(JSON.stringify(appState.studentCourses)),
          manualOverrides: JSON.parse(JSON.stringify(appState.manualOverrides))
        }
      };

      const existingIdx = excelDatabaseRecords.findIndex(r => r.protocol === record.protocol && r.ppcYear === record.ppcYear);
      if (existingIdx !== -1) {
        excelDatabaseRecords[existingIdx] = record;
      } else {
        excelDatabaseRecords.push(record);
      }
      persistExcelDatabaseToStorage();
    }

    function refreshSavedProtocolsDropdown() { /* Seletor removido; busca sob demanda via GET. */ }
    function restoreProtocolWorkspace(storageKey, notify = true) {
      const workspaces = getAllProtocolWorkspaces();
      const data = workspaces[storageKey];
      if (!data) return false;

      isRestoringState = true;
      try {
        appState.activeStorageKey = data.storageKey;
        appState.selectedPPC = data.selectedPPC || "2025";
        appState.selectedWorkbenchUCId = data.selectedWorkbenchUCId || PPC_MATRICES[appState.selectedPPC].courses[0].id;
        appState.student = {
          name: data.student?.name || "",
          ies: data.student?.ies || "",
          course: data.student?.course || "",
          protocol: data.student?.protocol || ""
        };
        appState.attachedFiles = data.attachedFiles || [];
        appState.studentCourses = data.studentCourses || [];
        appState.manualOverrides = data.manualOverrides || {};
        appState.evaluations = data.evaluations || {};
        appState.analysisExecuted = Boolean(data.analysisExecuted && Object.keys(appState.evaluations).length);
        appState.actionLog = data.actionLog || [];

        // Sync UI controls
        document.getElementById("global-ppc-select").value = appState.selectedPPC;
        const ppc = PPC_MATRICES[appState.selectedPPC];
        document.getElementById("ppc-heading").textContent = `Matriz Curricular Oficial — ${ppc.name}`;
        document.getElementById("ppc-hours-badge").textContent = `${ppc.totalHours.toLocaleString("pt-BR")}h • ${ppc.courses.length} UCs`;
        document.getElementById("ppc-subheading").textContent = ppc.subtitle;
        document.getElementById("step1-sub").textContent = `PPC ${appState.selectedPPC} (${ppc.totalHours.toLocaleString("pt-BR")}h)`;
        document.getElementById("col1-ppc-badge").textContent = `PPC ${appState.selectedPPC}`;

        document.getElementById("min-knowledge-pct").value = data.minKnowPct || 75;
        document.getElementById("min-ch-pct").value = data.minChPct || 75;
        document.getElementById("student-name").value = appState.student.name;
        document.getElementById("student-ies").value = appState.student.ies;
        document.getElementById("student-course").value = appState.student.course;
        document.getElementById("student-protocol").value = appState.student.protocol;
        document.getElementById("raw-transcript-textarea").value = data.rawTranscript || "";

        populateSemesterFilter();
        renderPPCTable();
        renderAttachedFiles();
        renderStudentCoursesTable();
        if (appState.analysisExecuted) recalculateAllPreservingManual();
        updateAuditLogCounter();
        refreshSavedProtocolsDropdown();

        try {
          localStorage.setItem(ACTIVE_PROTOCOL_KEY_STORAGE, storageKey);
        } catch (e) {}

        const targetStep = data.currentStep || 1;
        switchStep(targetStep);

        const badge = document.getElementById("autosave-status-badge");
        if (badge && data.updatedAt) {
          badge.innerHTML = `<i class="fa-solid fa-circle-check text-emerald-300"></i> Restaurado (${data.updatedAt})`;
        }

        if (notify) {
          showToast(`Protocolo ${appState.student.protocol} restaurado! Você pode continuar editando normalmente.`, "success");
        }
        return true;
      } finally {
        isRestoringState = false;
      }
    }

    async function switchActiveSavedProtocol(storageKey) {
      if (!storageKey) return;
      persistCurrentProtocolWorkspace(false);
      restoreProtocolWorkspace(storageKey, true);
      await pullSingleProtocolFromCloudIfNewer(storageKey);
    }

    function createNewProtocolWorkspace() {
      const hasData = Boolean((appState.student?.name || "").trim() || (appState.student?.ies || "").trim() ||
        (appState.student?.course || "").trim() || document.getElementById("raw-transcript-textarea")?.value?.trim() ||
        (appState.studentCourses || []).length || (appState.attachedFiles || []).length ||
        Object.keys(appState.manualOverrides || {}).length);
      if (window.analysisHasUnsavedChanges && hasData && !confirm("Existem alterações não salvas. Deseja iniciar uma nova análise e descartar essas alterações?")) return;
      window.analysisHasUnsavedChanges = false;
      const newProto = "";

      isRestoringState = true;
      appState.activeStorageKey = buildProtocolStorageKey(newProto, appState.selectedPPC);
      appState.student = { name: "", ies: "", course: "", protocol: newProto };
      appState.attachedFiles = [];
      appState.studentCourses = [];
      appState.manualOverrides = {};
      appState.evaluations = {};
      appState.analysisExecuted = false;
      appState.actionLog = [];

      document.getElementById("student-name").value = "";
      document.getElementById("student-ies").value = "";
      document.getElementById("student-course").value = "";
      document.getElementById("student-protocol").value = newProto;
      document.getElementById("raw-transcript-textarea").value = "";

      renderAttachedFiles();
      renderStudentCoursesTable();
      updateManualCounterBadge();
      updateAuditLogCounter();
      isRestoringState = false;

      recordProtocolAction("Novo Protocolo Criado", `Novo processo iniciado na matriz PPC ${appState.selectedPPC}.`, true);
      switchStep(2);
      showToast("Novo processo iniciado. Preencha o número do protocolo acadêmico na Etapa 2.", "info");
    }

    function forceSaveProtocolNow() {
      recordProtocolAction("Salvamento Manual Solicitado", `Gravação explícita do protocolo ${appState.student.protocol}.`, true);
      showToast(`Protocolo ${appState.student.protocol} gravado com segurança!`, "success");
    }

    function handleStudentFieldEdit(fieldName) {
      syncInputsToState();
      scheduleAutosave();
    }

    function handleProtocolNumberChange() {
      const newVal = document.getElementById("student-protocol").value.trim();
      document.getElementById("student-protocol").value = newVal;
      appState.student.protocol = newVal;
      recordProtocolAction("Número de Protocolo Alterado", `Identificador atualizado para ${newVal}.`, true);
    }

    function updateAuditLogCounter() {
      const el = document.getElementById("audit-log-count");
      if (el) el.textContent = (appState.actionLog || []).length;
    }

    function openAuditLogModal() {
      const modal = document.getElementById("audit-log-modal");
      const list = document.getElementById("audit-log-list");
      const sub = document.getElementById("audit-modal-subtitle");
      sub.textContent = `Protocolo ${appState.student.protocol} • ${(appState.actionLog || []).length} ação(ões) registrada(s)`;

      if (!appState.actionLog || appState.actionLog.length === 0) {
        list.innerHTML = `<div class="text-center text-slate-400 py-8">Nenhuma ação registrada neste protocolo ainda.</div>`;
      } else {
        list.innerHTML = appState.actionLog.map((item, i) => `
          <div class="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-start justify-between gap-3">
            <div>
              <div class="font-bold text-senai-navy flex items-center gap-1.5">
                <span class="w-5 h-5 rounded-full bg-senai-blue text-white text-[10px] inline-flex items-center justify-center">${appState.actionLog.length - i}</span>
                ${item.action}
              </div>
              ${item.detail ? `<div class="text-slate-600 mt-1">${item.detail}</div>` : ""}
            </div>
            <span class="text-[11px] font-mono text-slate-500 whitespace-nowrap bg-white px-2 py-0.5 rounded border border-slate-200">${item.timestamp}</span>
          </div>
        `).join("");
      }

      modal.classList.remove("hidden");
      modal.classList.add("flex");
    }

    function closeAuditLogModal() {
      const modal = document.getElementById("audit-log-modal");
      modal.classList.add("hidden");
      modal.classList.remove("flex");
    }

    // Wrap key interactive functions so every single action records an audit entry & auto-saves
    const _origSwitchStep = switchStep;
    switchStep = function(stepNum) {
      _origSwitchStep(stepNum);
    };

    const _origHandlePPCChange = handlePPCChange;
    handlePPCChange = function() {
      _origHandlePPCChange();
      recordProtocolAction("Matriz PPC Alterada", `Matriz curricular definida para PPC ${appState.selectedPPC}.`, true);
    };

    const _origExecuteCurricularAnalysis = executeCurricularAnalysis;
    executeCurricularAnalysis = function(navigateToReport = false) {
      _origExecuteCurricularAnalysis(navigateToReport);
      const ppc = PPC_MATRICES[appState.selectedPPC];
      const defCount = ppc.courses.filter(c => appState.evaluations[c.id]?.status === "DEFERIDO").length;
      recordProtocolAction("Análise de Aproveitamento Executada", `${defCount} UC(s) deferida(s) na matriz PPC ${appState.selectedPPC}.`, true);
    };

    const _origToggleLinkedOriginCourse = toggleLinkedOriginCourse;
    toggleLinkedOriginCourse = function(ucId, studentCourseId) {
      const ppc = PPC_MATRICES[appState.selectedPPC];
      const uc = ppc.courses.find(c => c.id === ucId);
      const sc = appState.studentCourses.find(c => c.id === studentCourseId);
      _origToggleLinkedOriginCourse(ucId, studentCourseId);
      recordProtocolAction("Vínculo de Disciplina Alterado (Confronto)", `UC "${uc?.name || ucId}" ↔ Disciplina "${sc?.name || studentCourseId}".`, true);
    };

    const _origCycleTargetTopicStatus = cycleTargetTopicStatus;
    cycleTargetTopicStatus = function(ucId, targetTopicId) {
      const ppc = PPC_MATRICES[appState.selectedPPC];
      const uc = ppc.courses.find(c => c.id === ucId);
      _origCycleTargetTopicStatus(ucId, targetTopicId);
      const st = appState.manualOverrides[ucId]?.topicMappings?.[targetTopicId]?.status || "";
      recordProtocolAction("Status de Tópico Validado Manualmente", `UC "${uc?.name || ucId}" → Status: ${st}.`, true);
    };

    const _origAssignOriginTopicToTarget = assignOriginTopicToTarget;
    assignOriginTopicToTarget = function(originCourseId, originTopicId, targetUcId, targetTopicId) {
      const ppc = PPC_MATRICES[appState.selectedPPC];
      const uc = ppc.courses.find(c => c.id === targetUcId);
      const sc = appState.studentCourses.find(c => c.id === originCourseId);
      _origAssignOriginTopicToTarget(originCourseId, originTopicId, targetUcId, targetTopicId);
      recordProtocolAction("Conhecimento Remanejado Lado a Lado", `Tópico de "${sc?.name || originCourseId}" vinculado à UC "${uc?.name || targetUcId}".`, true);
    };

    const _origRemoveMappedOriginTopic = removeMappedOriginTopic;
    removeMappedOriginTopic = function(ucId, targetTopicId, originTopicId) {
      const ppc = PPC_MATRICES[appState.selectedPPC];
      const uc = ppc.courses.find(c => c.id === ucId);
      _origRemoveMappedOriginTopic(ucId, targetTopicId, originTopicId);
      recordProtocolAction("Tópico Desvinculado", `Tópico removido da UC "${uc?.name || ucId}".`, true);
    };

    const _origResetManualOverrideForCurrentUC = resetManualOverrideForCurrentUC;
    resetManualOverrideForCurrentUC = function() {
      const ppc = PPC_MATRICES[appState.selectedPPC];
      const uc = ppc.courses.find(c => c.id === appState.selectedWorkbenchUCId);
      _origResetManualOverrideForCurrentUC();
      recordProtocolAction("Ajustes Manuais Resetados", `UC "${uc?.name || appState.selectedWorkbenchUCId}" retornou ao cálculo automático.`, true);
    };

    const _origSaveStudentCourseModal = saveStudentCourseModal;
    saveStudentCourseModal = function() {
      const name = document.getElementById("sc-name").value.trim();
      const status = document.getElementById("sc-status").value;
      _origSaveStudentCourseModal();
      recordProtocolAction("Disciplina de Origem Salva", `"${name}" (${status}).`, true);
    };

    const _origRemoveStudentCourse = removeStudentCourse;
    removeStudentCourse = function(courseId) {
      const sc = appState.studentCourses.find(c => c.id === courseId);
      _origRemoveStudentCourse(courseId);
      recordProtocolAction("Disciplina de Origem Removida", `"${sc?.name || courseId}".`, true);
    };

    const _origLoadRealisticExample = loadRealisticExample;
    loadRealisticExample = function() {
      _origLoadRealisticExample();
      recordProtocolAction("Caso Exemplo Carregado", `Protocolo ${appState.student.protocol} (${appState.student.name}) carregado.`, true);
    };

    const _origParseTranscriptText = parseTranscriptText;
    parseTranscriptText = function() {
      _origParseTranscriptText();
      recordProtocolAction("Texto de Histórico Extraído", `${appState.studentCourses.length} disciplina(s) no protocolo.`, true);
    };

    const _origClearAllStudentData = clearAllStudentData;
    clearAllStudentData = function() {
      _origClearAllStudentData();
      recordProtocolAction("Dados do Protocolo Limpos", `Campos e disciplinas reiniciados para ${appState.student.protocol}.`, true);
    };


    // =========================================================================
    // 11. CLOUD SYNC ENGINE (GOOGLE APPS SCRIPT + PLANILHA GOOGLE COMPARTILHADA)
    // =========================================================================
    const DEFAULT_CLOUD_API_URL = "https://script.google.com/macros/s/AKfycbwcQM0YWl96bCoXa380irpDyjd1mEGRAMbJKJNNLECHR2xnWhwZNITRgWIZfHbJaZU/exec";
    const CLOUD_API_URL_STORAGE_KEY = "senai_italo_bologna_cloud_api_url_v2";
    let cloudSyncTimer = null;

    function getCloudApiUrl() {
      try {
        const saved = (localStorage.getItem(CLOUD_API_URL_STORAGE_KEY) || "").trim();
        return saved || DEFAULT_CLOUD_API_URL;
      } catch (e) {
        return DEFAULT_CLOUD_API_URL;
      }
    }

    function setCloudBadgeState(state, detailText = "") {
      const badge = document.getElementById("cloud-sync-badge");
      const modalStatus = document.getElementById("cloud-modal-status-text");
      if (!badge) return;

      if (state === "syncing") {
        badge.className = "inline-flex items-center gap-1.5 text-[11px] font-semibold bg-amber-500/20 text-amber-200 border border-amber-400/30 px-2.5 py-1 rounded-lg transition cursor-pointer";
        badge.innerHTML = `<i class="fa-solid fa-arrows-rotate fa-spin text-amber-300"></i> <span>Sincronizando Planilha...</span>`;
        if (modalStatus) modalStatus.textContent = "Enviando/consultando dados na Planilha Google...";
      } else if (state === "synced") {
        badge.className = "inline-flex items-center gap-1.5 text-[11px] font-semibold bg-sky-500/25 hover:bg-sky-500/35 text-sky-100 border border-sky-300/40 px-2.5 py-1 rounded-lg transition cursor-pointer";
        badge.innerHTML = `<i class="fa-solid fa-cloud-check text-sky-300"></i> <span>Nuvem Sincronizada${detailText ? " (" + detailText + ")" : ""}</span>`;
        if (modalStatus) modalStatus.textContent = `Conectado à Planilha Google${detailText ? " (última sincronização às " + detailText + ")" : ""}.`;
      } else if (state === "error") {
        badge.className = "inline-flex items-center gap-1.5 text-[11px] font-semibold bg-rose-500/25 hover:bg-rose-500/35 text-rose-200 border border-rose-400/40 px-2.5 py-1 rounded-lg transition cursor-pointer";
        badge.innerHTML = `<i class="fa-solid fa-cloud-exclamation text-rose-300"></i> <span>Aviso Nuvem (salvo local)</span>`;
        if (modalStatus) modalStatus.textContent = detailText || "Não foi possível confirmar resposta do App da Web (os dados permanecem salvos localmente).";
      } else {
        badge.className = "inline-flex items-center gap-1.5 text-[11px] font-semibold bg-sky-500/25 hover:bg-sky-500/35 text-sky-100 border border-sky-300/40 px-2.5 py-1 rounded-lg transition cursor-pointer";
        badge.innerHTML = `<i class="fa-solid fa-cloud-arrow-up text-sky-300"></i> <span>Nuvem: Conectada</span>`;
        if (modalStatus) modalStatus.textContent = "App da Web configurado e pronto para sincronizar.";
      }
    }

    function openCloudConfigModal() {
      const input = document.getElementById("cloud-api-url-input");
      if (input) input.value = getCloudApiUrl();
      const modal = document.getElementById("cloud-config-modal");
      modal.classList.remove("hidden");
      modal.classList.add("flex");
    }

    function closeCloudConfigModal() {
      const modal = document.getElementById("cloud-config-modal");
      modal.classList.add("hidden");
      modal.classList.remove("flex");
    }

    function resetDefaultCloudApiUrl() {
      try {
        localStorage.setItem(CLOUD_API_URL_STORAGE_KEY, DEFAULT_CLOUD_API_URL);
      } catch (e) {}
      const input = document.getElementById("cloud-api-url-input");
      if (input) input.value = DEFAULT_CLOUD_API_URL;
      showToast("URL oficial do App da Web restaurada.", "info");
    }

    function copyRelationalAppsScriptToClipboard() {
      const scriptCode = `const SPREADSHEET_ID = "1RlJj3UbRsn1IohOqR5UWFoAZL2ImzBopMnU5rPgvQkw";
const SHEET_WORKSPACES = "Protocolos_Workspaces";
const SHEET_CONSOLIDATED = "Consolidado_Pareceres";
const SHEET_DETAILS = "Base_Detalhada_UCs";

function getSheets() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  return {
    wsSheet: ss.getSheetByName(SHEET_WORKSPACES),
    consSheet: ss.getSheetByName(SHEET_CONSOLIDATED),
    detSheet: ss.getSheetByName(SHEET_DETAILS)
  };
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action ? e.parameter.action : "list").toLowerCase();
    const { wsSheet } = getSheets();
    const lastRow = wsSheet.getLastRow();
    if (lastRow < 2) return jsonResponse({ ok: true, items: [] });

    const rows = wsSheet.getRange(2, 1, lastRow - 1, 7).getValues();
    const items = rows
      .filter(r => r[0])
      .map(r => ({
        storageKey: String(r[0]),
        protocol: String(r[1]),
        studentName: String(r[2]),
        ies: String(r[3]),
        ppc: String(r[4]),
        updatedAt: String(r[5]),
        payload: r[6] ? JSON.parse(String(r[6])) : null
      }));

    if (action === "get" && e.parameter.key) {
      const found = items.find(i => i.storageKey === e.parameter.key) || null;
      return jsonResponse({ ok: true, item: found });
    }

    const summary = items.map(({ payload, ...rest }) => rest);
    return jsonResponse({ ok: true, items: summary });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message });
  }
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (body.action !== "saveProtocol") {
      return jsonResponse({ ok: false, error: "Ação não suportada" });
    }

    const { wsSheet, consSheet, detSheet } = getSheets();
    const key = String(body.storageKey);
    const payloadStr = JSON.stringify(body.payload || {});
    const updatedAt = body.updatedAt || new Date().toLocaleString("pt-BR");

    // 1. Upsert em Protocolos_Workspaces
    const lastRow = wsSheet.getLastRow();
    let targetRow = -1;
    if (lastRow >= 2) {
      const keys = wsSheet.getRange(2, 1, lastRow - 1, 1).getValues().flat();
      const idx = keys.indexOf(key);
      if (idx !== -1) targetRow = idx + 2;
    }
    const wsRow = [key, body.protocol || "", body.studentName || "", body.ies || "", body.ppc || "2025", updatedAt, payloadStr];
    if (targetRow !== -1) wsSheet.getRange(targetRow, 1, 1, 7).setValues([wsRow]);
    else wsSheet.appendRow(wsRow);

    // 2. Atualizar Base_Detalhada_UCs preservando fórmula Pct_CH (=K/I)
    if (Array.isArray(body.ucDetails) && detSheet) {
      const dLast = detSheet.getLastRow();
      if (dLast >= 2) {
        const allDet = detSheet.getRange(2, 1, dLast - 1, 16).getValues();
        const kept = allDet.filter(r => String(r[1]) !== String(body.protocol) || String(r[4]) !== String(body.ppc));
        detSheet.getRange(2, 1, dLast - 1, 16).clearContent();
        if (kept.length > 0) {
          detSheet.getRange(2, 1, kept.length, 16).setValues(kept);
          for (let i = 0; i < kept.length; i++) {
            const rNum = i + 2;
            detSheet.getRange(rNum, 12).setFormula("=IF(I" + rNum + ">0;K" + rNum + "/I" + rNum + ";0)");
          }
        }
      }
      const startRow = Math.max(2, detSheet.getLastRow() + 1);
      const dateOnly = updatedAt.split(" ")[0];
      body.ucDetails.forEach((u, idx) => {
        const rNum = startRow + idx;
        detSheet.getRange(rNum, 1, 1, 16).setValues([[
          dateOnly, u.protocol, u.studentName, u.ies, u.ppcYear,
          u.ucCode, u.period, u.ucName, u.ucCH, u.linkedOriginCourses,
          u.originCH, "", (Number(u.knowledgePct) || 0) / 100,
          u.decisionSource, u.status, u.justification
        ]]);
        detSheet.getRange(rNum, 12).setFormula("=IF(I" + rNum + ">0;K" + rNum + "/I" + rNum + ";0)");
      });
    }

    // 3. Upsert em Consolidado_Pareceres preservando fórmulas dinâmicas e linha TOTAL
    if (body.summary && consSheet) {
      const s = body.summary;
      const cLast = consSheet.getLastRow();
      let cRow = -1;
      let totalRow = -1;
      if (cLast >= 2) {
        const cKeys = consSheet.getRange(2, 1, cLast - 1, 1).getValues().flat();
        const cIdx = cKeys.indexOf(key);
        if (cIdx !== -1) cRow = cIdx + 2;
        const tIdx = cKeys.findIndex(v => String(v).toUpperCase().includes("TOTAL"));
        if (tIdx !== -1) totalRow = tIdx + 2;
      }

      if (cRow === -1) {
        if (totalRow !== -1) {
          consSheet.insertRowBefore(totalRow);
          cRow = totalRow;
        } else {
          cRow = cLast + 1;
        }
      }

      consSheet.getRange(cRow, 1, 1, 5).setValues([[key, s.protocol || "", s.studentName || "", s.ies || "", s.ppc || "2025"]]);
      consSheet.getRange(cRow, 6).setFormula('=COUNTIFS(Base_Detalhada_UCs!$B$2:$B$500;B' + cRow + ';Base_Detalhada_UCs!$E$2:$E$500;E' + cRow + ';Base_Detalhada_UCs!$O$2:$O$500;"DEFERIDO")');
      consSheet.getRange(cRow, 7).setFormula('=SUMIFS(Base_Detalhada_UCs!$I$2:$I$500;Base_Detalhada_UCs!$B$2:$B$500;B' + cRow + ';Base_Detalhada_UCs!$E$2:$E$500;E' + cRow + ';Base_Detalhada_UCs!$O$2:$O$500;"DEFERIDO")');
      consSheet.getRange(cRow, 8).setFormula('=IF(E' + cRow + '="2019";G' + cRow + '/4100;G' + cRow + '/3960)');
      consSheet.getRange(cRow, 9, 1, 2).setValues([[s.manualAdjustmentsCount || 0, updatedAt]]);
    }

    return jsonResponse({ ok: true, storageKey: key, updatedAt });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message });
  }
}`;
      navigator.clipboard.writeText(scriptCode).then(() => {
        showToast("Script atualizado copiado! Cole em Extensões > Apps Script da planilha.", "success");
      }).catch(() => {
        showToast("Não foi possível copiar automaticamente.", "warning");
      });
    }

    async function saveCloudApiUrl() {
      const val = (document.getElementById("cloud-api-url-input")?.value || "").trim();
      if (!val || !val.startsWith("https://")) {
        showToast("Informe uma URL HTTPS válida gerada pelo Google Apps Script.", "warning");
        return;
      }
      try {
        localStorage.setItem(CLOUD_API_URL_STORAGE_KEY, val);
      } catch (e) {}
      closeCloudConfigModal();
      showToast("Sincronizando protocolos com a Planilha Google...", "info");
      await syncAllFromCloudNow(false);
      await pushCurrentNowToCloud();
    }

    function buildCurrentProtocolSummaryForCloud() {
      const ppc = PPC_MATRICES[appState.selectedPPC];
      const evalList = ppc.courses.map(c => appState.evaluations[c.id]).filter(Boolean);
      const deferred = evalList.filter(e => e.status === "DEFERIDO");
      const manualCount = evalList.filter(e => e.isManual).length;
      const dispensedCH = deferred.reduce((s, e) => s + e.ppcCourse.ch, 0);
      const completionPct = Number(((dispensedCH / ppc.totalHours) * 100).toFixed(1));
      return {
        protocol: appState.student.protocol || "",
        studentName: appState.student.name || "",
        ies: appState.student.ies || "",
        ppc: appState.selectedPPC,
        deferredCount: deferred.length,
        dispensedCH,
        completionPct,
        manualAdjustmentsCount: manualCount
      };
    }

    function buildUcDetailsForCloud() {
      const ppc = PPC_MATRICES[appState.selectedPPC];
      const evalList = ppc.courses.map(c => appState.evaluations[c.id]).filter(Boolean);
      const getPeriodOrder = (p) => {
        const m = String(p || "").match(/(\d+)/);
        return m ? parseInt(m[1], 10) : 999;
      };
      return evalList
        .filter(e => e.status === "DEFERIDO" || e.status === "INDEFERIDO")
        .sort((a, b) => getPeriodOrder(a.ppcCourse.period) - getPeriodOrder(b.ppcCourse.period))
        .map(e => ({
          protocol: appState.student.protocol || "",
          studentName: appState.student.name || "",
          ies: appState.student.ies || "",
          ppcYear: appState.selectedPPC,
          ucCode: e.ppcCourse.code,
          period: e.ppcCourse.period,
          ucName: e.ppcCourse.name,
          ucCH: e.ppcCourse.ch,
          linkedOriginCourses: e.linkedCourses.map(c => `${c.name} (${c.ch}h)`).join(" + ") || "Nenhuma",
          originCH: e.totalOriginCH,
          chPct: e.chPct,
          knowledgePct: e.knowledgePct,
          decisionSource: e.isManual ? "Ajuste Manual" : (e.linkedCourses.length > 1 ? "Junção de Disciplinas" : "Análise Individual"),
          status: e.status,
          justification: e.justification
        }));
    }

    function scheduleCloudSync(wsSnapshot) {
      const url = getCloudApiUrl();
      if (!url) return;
      clearTimeout(cloudSyncTimer);
      cloudSyncTimer = setTimeout(() => {
        pushWorkspaceToCloud(wsSnapshot, false);
      }, 800);
    }

    async function pushCurrentNowToCloud() {
      persistCurrentProtocolWorkspace(false);
      const workspaces = getAllProtocolWorkspaces();
      const ws = workspaces[appState.activeStorageKey];
      if (ws) {
        await pushWorkspaceToCloud(ws, true);
      }
    }

    async function pushWorkspaceToCloud(wsData, notifyUser = false) {
      const url = getCloudApiUrl();
      if (!url || !wsData) return;

      setCloudBadgeState("syncing");
      try {
        const resp = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "saveProtocol",
            storageKey: wsData.storageKey,
            protocol: wsData.student?.protocol || "",
            studentName: wsData.student?.name || "",
            ies: wsData.student?.ies || "",
            ppc: wsData.selectedPPC || "2025",
            updatedAt: wsData.updatedAt,
            payload: wsData,
            summary: buildCurrentProtocolSummaryForCloud(),
            ucDetails: buildUcDetailsForCloud()
          })
        });
        const text = await resp.text();
        let data = {};
        try { data = JSON.parse(text); } catch (e) {}
        if (resp.ok && (data.ok !== false)) {
          const nowTime = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
          setCloudBadgeState("synced", nowTime);
          if (notifyUser) {
            showToast(`Protocolo ${wsData.student?.protocol || ""} sincronizado com a Planilha Google!`, "success");
          }
        } else {
          setCloudBadgeState("error", data?.error || "Resposta inesperada do App da Web.");
        }
      } catch (err) {
        setCloudBadgeState("error", "Sem conexão com o App da Web no momento (dados mantidos localmente).");
      }
    }

    async function pullSingleProtocolFromCloudIfNewer(storageKey) {
      const url = getCloudApiUrl();
      if (!url || !storageKey) return;

      setCloudBadgeState("syncing");
      try {
        const resp = await fetch(`${url}?action=get&key=${encodeURIComponent(storageKey)}`);
        const data = await resp.json();
        if (data && data.ok && data.item && data.item.payload) {
          const cloudWs = data.item.payload;
          const workspaces = getAllProtocolWorkspaces();
          const localWs = workspaces[storageKey];

          if (!localWs || localWs._cloudStub || (cloudWs.updatedAt && cloudWs.updatedAt !== localWs.updatedAt)) {
            workspaces[storageKey] = cloudWs;
            saveAllProtocolWorkspaces(workspaces);
            if (appState.activeStorageKey === storageKey) {
              restoreProtocolWorkspace(storageKey, false);
              showToast(`Versão mais recente do protocolo ${cloudWs.student?.protocol || ""} carregada da Planilha Google!`, "info");
            }
          }
          const nowTime = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
          setCloudBadgeState("synced", nowTime);
        }
      } catch (err) {
        setCloudBadgeState("error");
      }
    }

    async function syncAllFromCloudNow(notifyIfEmpty = false) {
      const url = getCloudApiUrl();
      if (!url) return;

      setCloudBadgeState("syncing");
      try {
        const resp = await fetch(`${url}?action=list`);
        const data = await resp.json();
        if (data && data.ok && Array.isArray(data.items)) {
          const workspaces = getAllProtocolWorkspaces();
          let mergedCount = 0;

          data.items.forEach(item => {
            if (!item.storageKey) return;
            if (!workspaces[item.storageKey]) {
              workspaces[item.storageKey] = {
                storageKey: item.storageKey,
                updatedAt: item.updatedAt || "",
                selectedPPC: item.ppc || "2025",
                student: {
                  name: item.studentName || "",
                  ies: item.ies || "",
                  course: "",
                  protocol: item.protocol || item.storageKey
                },
                studentCourses: [],
                manualOverrides: {},
                actionLog: [],
                _cloudStub: true
              };
              mergedCount++;
            }
          });

          saveAllProtocolWorkspaces(workspaces);
          refreshSavedProtocolsDropdown();

          const nowTime = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
          setCloudBadgeState("synced", nowTime);

          if (appState.activeStorageKey) {
            await pullSingleProtocolFromCloudIfNewer(appState.activeStorageKey);
          }
          if (mergedCount > 0) {
            showToast(`${mergedCount} protocolo(s) sincronizado(s) da Planilha Google!`, "success");
          } else if (notifyIfEmpty) {
            showToast("Lista de protocolos sincronizada com a Planilha Google.", "info");
          }
        } else {
          setCloudBadgeState("error", data?.error || "Verifique as abas da Planilha Google.");
        }
      } catch (err) {
        setCloudBadgeState("error", "Falha ao consultar a Planilha Google (operando com backup local).");
      }
    }

    // Alerta nativo quando houver conteúdo alterado ainda não salvo.
    function hasMeaningfulAnalysisData() {
      const student = appState.student || {};
      const raw = document.getElementById("raw-transcript-textarea")?.value?.trim() || "";
      return Boolean((student.name || "").trim() || (student.ies || "").trim() ||
        (student.course || "").trim() || raw || (appState.studentCourses || []).length ||
        (appState.attachedFiles || []).length || Object.keys(appState.manualOverrides || {}).length);
    }
    window.analysisHasUnsavedChanges = window.analysisHasUnsavedChanges || false;
    window.addEventListener("beforeunload", event => {
      if (window.analysisHasUnsavedChanges && hasMeaningfulAnalysisData()) {
        event.preventDefault();
        event.returnValue = "Há alterações não salvas. Deseja sair sem salvar?";
        return event.returnValue;
      }
    });
    window.addEventListener("analysis-saved", () => { window.analysisHasUnsavedChanges = false; });

    // =========================================================================
    // 12. INITIALIZATION (WITH AUTOMATIC SESSION RECOVERY & CLOUD SYNC)
    // =========================================================================
    window.addEventListener("DOMContentLoaded", async () => {
      try {
        await loadPPCsFromDatabase();
      } catch (error) {
        console.error("Falha ao inicializar matrizes PPC:", error);
        showToast(error.message || "Não foi possível carregar as matrizes PPC do banco.", "error");
        return;
      }
      populateSemesterFilter();
      renderPPCTable();
      setupFileDropZone();
      loadExcelDatabaseFromStorage();

      // Os protocolos salvos são carregados exclusivamente do H2 pelo api-bridge.js.
      // Não restaurar cópias automáticas antigas do localStorage.
      refreshSavedProtocolsDropdown();
      await syncAllFromCloudNow(false);
    });
  