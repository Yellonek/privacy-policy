(() => {
    'use strict';

    const STORAGE_SESSION_KEY = 'secret_santa_session_v2';

    const state = {
        supabase: null,
        bootstrap: {
            adminConfigured: false,
            hasDraw: false,
            participants: []
        },
        session: {
            name: null,
            pin: null
        },
        participant: null,
        familyMembers: [],
        ideasForAssigned: [],
        myIdeas: [],
        isMasked: false,
        pinVisible: false,
        admin: {
            password: null,
            status: null
        }
    };

    const dom = {};

    function cacheDom() {
        dom.configWarning = document.getElementById('config-warning');
        dom.configWarningText = document.getElementById('config-warning-text');

        dom.loadingView = document.getElementById('loading-view');
        dom.loadingText = document.getElementById('loading-text');

        dom.loginView = document.getElementById('login-view');
        dom.noDrawNotice = document.getElementById('no-draw-notice');
        dom.loginForm = document.getElementById('login-form');
        dom.loginName = document.getElementById('login-name');
        dom.pinFieldsWrap = document.getElementById('pin-fields-wrap');
        dom.pinSetupNotice = document.getElementById('pin-setup-notice');
        dom.pinLabel = document.getElementById('pin-label');
        dom.pinInput = document.getElementById('pin-input');
        dom.togglePinVisibility = document.getElementById('toggle-pin-visibility');
        dom.pinConfirmGroup = document.getElementById('pin-confirm-group');
        dom.pinConfirmInput = document.getElementById('pin-confirm-input');
        dom.loginError = document.getElementById('login-error');
        dom.loginSubmit = document.getElementById('login-submit');

        dom.dashboardView = document.getElementById('dashboard-view');
        dom.greetingName = document.getElementById('greeting-name');
        dom.refreshBtn = document.getElementById('refresh-btn');
        dom.logoutBtn = document.getElementById('logout-btn');
        dom.dashboardError = document.getElementById('dashboard-error');

        dom.assignedName = document.getElementById('assigned-name');
        dom.toggleRevealBtn = document.getElementById('toggle-reveal-btn');

        dom.assignedIdeasHeading = document.getElementById('assigned-ideas-heading');
        dom.assignedIdeasCount = document.getElementById('assigned-ideas-count');
        dom.assignedIdeasList = document.getElementById('assigned-ideas-list');
        dom.assignedIdeasEmpty = document.getElementById('assigned-ideas-empty');

        dom.addIdeaForm = document.getElementById('add-idea-form');
        dom.ideaRecipient = document.getElementById('idea-recipient');
        dom.ideaTitle = document.getElementById('idea-title');
        dom.ideaLink = document.getElementById('idea-link');
        dom.ideaNote = document.getElementById('idea-note');
        dom.addIdeaFeedback = document.getElementById('add-idea-feedback');
        dom.addIdeaSubmit = document.getElementById('add-idea-submit');

        dom.myIdeasCount = document.getElementById('my-ideas-count');
        dom.myIdeasFeedback = document.getElementById('my-ideas-feedback');
        dom.myIdeasList = document.getElementById('my-ideas-list');
        dom.myIdeasEmpty = document.getElementById('my-ideas-empty');

        dom.openAdminBtn = document.getElementById('open-admin-btn');
        dom.adminView = document.getElementById('admin-view');
        dom.adminBackBtn = document.getElementById('admin-back-btn');
        dom.adminLogoutBtn = document.getElementById('admin-logout-btn');

        dom.adminSetupCard = document.getElementById('admin-setup-card');
        dom.adminSetupForm = document.getElementById('admin-setup-form');
        dom.adminNewPassword = document.getElementById('admin-new-password');
        dom.adminNewPasswordConfirm = document.getElementById('admin-new-password-confirm');
        dom.adminSetupError = document.getElementById('admin-setup-error');
        dom.adminSetupSubmit = document.getElementById('admin-setup-submit');

        dom.adminLoginCard = document.getElementById('admin-login-card');
        dom.adminLoginForm = document.getElementById('admin-login-form');
        dom.adminLoginPassword = document.getElementById('admin-login-password');
        dom.adminLoginError = document.getElementById('admin-login-error');
        dom.adminLoginSubmit = document.getElementById('admin-login-submit');

        dom.adminPanelContent = document.getElementById('admin-panel-content');
        dom.adminGlobalFeedback = document.getElementById('admin-global-feedback');

        dom.adminDrawForm = document.getElementById('admin-draw-form');
        dom.adminNamesInput = document.getElementById('admin-names-input');
        dom.adminExclusionsInput = document.getElementById('admin-exclusions-input');
        dom.adminClearIdeasCheckbox = document.getElementById('admin-clear-ideas');
        dom.adminKeepPinsCheckbox = document.getElementById('admin-keep-pins');
        dom.adminDrawFeedback = document.getElementById('admin-draw-feedback');
        dom.adminDrawActions = document.getElementById('admin-draw-actions');
        dom.adminDrawSubmit = document.getElementById('admin-draw-submit');

        dom.adminIdeasCount = document.getElementById('admin-ideas-count');
        dom.adminClearIdeasFeedback = document.getElementById('admin-clear-ideas-feedback');
        dom.adminClearIdeasActions = document.getElementById('admin-clear-ideas-actions');
        dom.adminClearIdeasBtn = document.getElementById('admin-clear-ideas-btn');

        dom.adminRefreshBtn = document.getElementById('admin-refresh-btn');
        dom.adminLastDraw = document.getElementById('admin-last-draw');
        dom.adminParticipantsFeedback = document.getElementById('admin-participants-feedback');
        dom.adminParticipantsList = document.getElementById('admin-participants-list');
        dom.adminParticipantsEmpty = document.getElementById('admin-participants-empty');
    }

    function normalizePin(rawPin) {
        return String(rawPin || '').trim().toUpperCase();
    }

    function normalizeOptionalHttpUrl(rawValue) {
        const trimmed = String(rawValue || '').trim();
        if (!trimmed) {
            return { valid: true, value: null };
        }

        const candidate = /^www\./i.test(trimmed) ? `https://${trimmed}` : trimmed;
        try {
            const parsed = new URL(candidate);
            if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
                return { valid: false, value: null };
            }
            if (parsed.href.length > 1000) {
                return { valid: false, value: null };
            }
            return { valid: true, value: parsed.href };
        } catch {
            return { valid: false, value: null };
        }
    }

    function formatDatePl(isoString) {
        if (!isoString) return '';
        const date = new Date(isoString);
        if (Number.isNaN(date.getTime())) return '';
        return new Intl.DateTimeFormat('pl-PL', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        }).format(date);
    }

    function isConfigValid() {
        const cfg = window.SANTA_CONFIG;
        if (!cfg || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) {
            return false;
        }
        const urlLooksPlaceholder = cfg.SUPABASE_URL.includes('TWOJ-PROJEKT');
        const keyLooksPlaceholder = cfg.SUPABASE_ANON_KEY.includes('TWOJ-KLUCZ');
        return !urlLooksPlaceholder && !keyLooksPlaceholder && /^https:\/\//i.test(cfg.SUPABASE_URL);
    }

    function showConfigWarning(message) {
        if (message) {
            dom.configWarningText.textContent = message;
        }
        dom.configWarning.hidden = false;
    }

    function setView(viewName) {
        dom.loadingView.hidden = viewName !== 'loading';
        dom.loginView.hidden = viewName !== 'login';
        dom.dashboardView.hidden = viewName !== 'dashboard';
        dom.adminView.hidden = viewName !== 'admin';
        dom.openAdminBtn.hidden = viewName === 'admin';
    }

    function showAlert(el, message, type = 'error') {
        el.textContent = message;
        el.className = `alert alert-${type}`;
        el.hidden = false;
    }

    function hideAlert(el) {
        el.textContent = '';
        el.hidden = true;
    }

    function setButtonLoading(button, isLoading, loadingText, defaultText) {
        const label = button.querySelector('.btn-label');
        button.disabled = isLoading;
        if (label) {
            label.textContent = isLoading ? loadingText : defaultText;
        } else {
            button.textContent = isLoading ? loadingText : defaultText;
        }
    }

    function safeSaveSession(name, pin) {
        try {
            window.localStorage.setItem(
                STORAGE_SESSION_KEY,
                JSON.stringify({ name, pin })
            );
        } catch {
            // Ignorujemy brak dostępu do localStorage
        }
    }

    function safeLoadSession() {
        try {
            const raw = window.localStorage.getItem(STORAGE_SESSION_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed.name !== 'string' || typeof parsed.pin !== 'string') {
                return null;
            }
            return {
                name: parsed.name.trim(),
                pin: normalizePin(parsed.pin)
            };
        } catch {
            return null;
        }
    }

    function safeClearSession() {
        try {
            window.localStorage.removeItem(STORAGE_SESSION_KEY);
        } catch {
            // Ignorujemy brak dostępu do localStorage
        }
    }

    function mapBackendError(err) {
        const msg = String((err && err.message) || '');
        if (msg.includes('INVALID_PIN_FORMAT')) {
            return 'PIN powinien mieć od 4 do 12 znaków.';
        }
        if (msg.includes('INVALID_PARTICIPANT')) {
            return 'Wybrana osoba nie istnieje na liście uczestników.';
        }
        if (msg.includes('PIN_ALREADY_SET')) {
            return 'Ta osoba ma już ustawiony PIN. Wpisz swój dotychczasowy PIN.';
        }
        if (msg.includes('INVALID_PIN')) {
            return 'Niepoprawny PIN lub sesja wygasła. Sprawdź kod lub poproś organizatora o reset PIN-u.';
        }
        if (msg.includes('INVALID_RECIPIENT')) {
            return 'Wybrana osoba nie istnieje na liście uczestników.';
        }
        if (msg.includes('INVALID_TITLE')) {
            return 'Wpisz poprawną nazwę pomysłu (1–200 znaków).';
        }
        if (msg.includes('INVALID_LINK')) {
            return 'Link musi zaczynać się od http:// lub https:// (maks. 1000 znaków).';
        }
        if (msg.includes('INVALID_NOTE')) {
            return 'Uwaga jest zbyt długa (maksymalnie 1000 znaków).';
        }
        if (msg.includes('INVALID_ADMIN_PASSWORD_FORMAT')) {
            return 'Hasło organizatora musi mieć od 6 do 100 znaków.';
        }
        if (msg.includes('ADMIN_ALREADY_CONFIGURED')) {
            return 'Hasło organizatora zostało już ustawione wcześniej.';
        }
        if (msg.includes('ADMIN_NOT_CONFIGURED')) {
            return 'Hasło organizatora nie zostało jeszcze ustawione.';
        }
        if (msg.includes('INVALID_ADMIN_PASSWORD')) {
            return 'Niepoprawne hasło organizatora.';
        }
        if (msg.includes('TOO_FEW_PARTICIPANTS')) {
            return 'Potrzebujesz co najmniej 2 uczestników do przeprowadzenia losowania.';
        }
        if (msg.includes('TOO_MANY_PARTICIPANTS')) {
            return 'Maksymalna liczba uczestników to 100.';
        }
        if (msg.includes('INVALID_PARTICIPANT_NAME')) {
            return 'Każde imię może mieć maksymalnie 80 znaków.';
        }
        if (msg.includes('DUPLICATE_NAMES')) {
            return 'Imiona uczestników na liście nie mogą się powtarzać.';
        }
        if (msg.includes('INVALID_EXCLUSION')) {
            return 'Nieprawidłowe wykluczenie pary. Upewnij się, że oba imiona znajdują się na liście uczestników i są różne.';
        }
        if (msg.includes('DRAW_IMPOSSIBLE')) {
            return 'Nie udało się ułożyć losowania przy podanych wykluczeniach. Zmniejsz liczbę wykluczonych par i spróbuj ponownie.';
        }
        return 'Wystąpił problem z połączeniem z bazą danych. Spróbuj ponownie za chwilę.';
    }

    async function fetchBootstrap() {
        const { data, error } = await state.supabase.rpc('get_app_bootstrap');
        if (error) {
            throw error;
        }
        state.bootstrap = {
            adminConfigured: Boolean(data && data.admin_configured),
            hasDraw: Boolean(data && data.has_draw),
            participants: Array.isArray(data && data.participants) ? data.participants : []
        };
        return state.bootstrap;
    }

    function getSelectedBootstrapParticipant() {
        const selectedName = dom.loginName.value;
        return state.bootstrap.participants.find((p) => p.name === selectedName) || null;
    }

    function applyPinVisibility() {
        const type = state.pinVisible ? 'text' : 'password';
        dom.pinInput.type = type;
        dom.pinConfirmInput.type = type;
        dom.togglePinVisibility.textContent = state.pinVisible ? 'Ukryj' : 'Pokaż';
        dom.togglePinVisibility.setAttribute('aria-pressed', String(state.pinVisible));
    }

    function updateLoginFieldsForSelection() {
        hideAlert(dom.loginError);
        const selected = getSelectedBootstrapParticipant();

        if (!selected) {
            dom.pinFieldsWrap.hidden = true;
            dom.loginSubmit.disabled = true;
            setButtonLoading(dom.loginSubmit, false, 'Logowanie...', 'Zobacz moje losowanie');
            return;
        }

        dom.pinFieldsWrap.hidden = false;
        dom.loginSubmit.disabled = false;

        if (selected.has_pin) {
            dom.pinSetupNotice.hidden = true;
            dom.pinLabel.textContent = 'Twój PIN';
            dom.pinInput.autocomplete = 'current-password';
            dom.pinConfirmGroup.hidden = true;
            dom.pinConfirmInput.required = false;
            dom.pinConfirmInput.value = '';
            setButtonLoading(dom.loginSubmit, false, 'Logowanie...', 'Zobacz moje losowanie');
        } else {
            dom.pinSetupNotice.hidden = false;
            dom.pinLabel.textContent = 'Ustaw swój własny PIN';
            dom.pinInput.autocomplete = 'new-password';
            dom.pinConfirmGroup.hidden = false;
            dom.pinConfirmInput.required = true;
            setButtonLoading(dom.loginSubmit, false, 'Zapisywanie...', 'Ustaw PIN i zobacz losowanie');
        }
    }

    function renderLoginView(preselectName) {
        const { hasDraw, participants } = state.bootstrap;

        if (!hasDraw || participants.length < 2) {
            dom.noDrawNotice.hidden = false;
            dom.loginForm.hidden = true;
            return;
        }

        dom.noDrawNotice.hidden = true;
        dom.loginForm.hidden = false;

        const previous = preselectName || dom.loginName.value;
        dom.loginName.replaceChildren();

        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = 'Wybierz swoje imię...';
        dom.loginName.appendChild(placeholder);

        for (const p of participants) {
            const option = document.createElement('option');
            option.value = p.name;
            option.textContent = p.has_pin ? p.name : `${p.name} (pierwsze wejście)`;
            dom.loginName.appendChild(option);
        }

        if (previous && participants.some((p) => p.name === previous)) {
            dom.loginName.value = previous;
        }

        updateLoginFieldsForSelection();
    }

    async function fetchDashboard(name, pin) {
        const { data, error } = await state.supabase.rpc('get_santa_dashboard', {
            p_name: name,
            p_pin: pin
        });
        if (error) {
            throw error;
        }
        return data;
    }

    function applyRevealMask() {
        dom.assignedName.classList.toggle('is-masked', state.isMasked);
        dom.toggleRevealBtn.textContent = state.isMasked ? 'Pokaż imię' : 'Ukryj imię';
        dom.toggleRevealBtn.setAttribute('aria-pressed', String(state.isMasked));
    }

    function renderRecipientSelect() {
        const previousValue = dom.ideaRecipient.value;
        dom.ideaRecipient.replaceChildren();

        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = 'Wybierz osobę z rodziny...';
        dom.ideaRecipient.appendChild(placeholder);

        const ownName = state.participant ? state.participant.name : '';

        for (const memberName of state.familyMembers) {
            const option = document.createElement('option');
            option.value = memberName;
            option.textContent = memberName === ownName ? `${memberName} (ja)` : memberName;
            dom.ideaRecipient.appendChild(option);
        }

        if (previousValue && state.familyMembers.includes(previousValue)) {
            dom.ideaRecipient.value = previousValue;
        }
    }

    function createLinkElement(rawUrl) {
        const check = normalizeOptionalHttpUrl(rawUrl);
        if (!check.valid || !check.value) {
            return null;
        }
        const anchor = document.createElement('a');
        anchor.className = 'idea-link';
        anchor.href = check.value;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.textContent = 'Otwórz link ↗';
        return anchor;
    }

    function renderAssignedIdeas() {
        const assignedTo = state.participant ? state.participant.assigned_to : '';
        dom.assignedIdeasHeading.textContent = assignedTo
            ? `Pomysły dla: ${assignedTo}`
            : 'Pomysły dla wylosowanej osoby';

        const ideas = Array.isArray(state.ideasForAssigned) ? state.ideasForAssigned : [];
        dom.assignedIdeasCount.textContent = String(ideas.length);
        dom.assignedIdeasList.replaceChildren();

        if (ideas.length === 0) {
            dom.assignedIdeasList.hidden = true;
            dom.assignedIdeasEmpty.hidden = false;
            return;
        }

        dom.assignedIdeasEmpty.hidden = true;
        dom.assignedIdeasList.hidden = false;

        for (const idea of ideas) {
            const li = document.createElement('li');
            li.className = 'idea-item';

            const header = document.createElement('div');
            header.className = 'idea-item-header';

            const titleEl = document.createElement('h3');
            titleEl.className = 'idea-title';
            titleEl.textContent = idea.title;
            header.appendChild(titleEl);

            if (idea.created_at) {
                const dateEl = document.createElement('span');
                dateEl.className = 'idea-date';
                dateEl.textContent = formatDatePl(idea.created_at);
                header.appendChild(dateEl);
            }

            li.appendChild(header);

            if (idea.note) {
                const noteEl = document.createElement('p');
                noteEl.className = 'idea-note';
                noteEl.textContent = idea.note;
                li.appendChild(noteEl);
            }

            const linkEl = createLinkElement(idea.link);
            if (linkEl) {
                const footer = document.createElement('div');
                footer.className = 'idea-footer';
                footer.appendChild(linkEl);
                li.appendChild(footer);
            }

            dom.assignedIdeasList.appendChild(li);
        }
    }

    function renderMyIdeas() {
        const ideas = Array.isArray(state.myIdeas) ? state.myIdeas : [];
        dom.myIdeasCount.textContent = String(ideas.length);
        dom.myIdeasList.replaceChildren();

        if (ideas.length === 0) {
            dom.myIdeasList.hidden = true;
            dom.myIdeasEmpty.hidden = false;
            return;
        }

        dom.myIdeasEmpty.hidden = true;
        dom.myIdeasList.hidden = false;

        for (const idea of ideas) {
            const li = document.createElement('li');
            li.className = 'idea-item';

            const header = document.createElement('div');
            header.className = 'idea-item-header';

            const recipientBadge = document.createElement('span');
            recipientBadge.className = 'idea-recipient-badge';
            recipientBadge.textContent = `Dla: ${idea.recipient}`;
            header.appendChild(recipientBadge);

            if (idea.created_at) {
                const dateEl = document.createElement('span');
                dateEl.className = 'idea-date';
                dateEl.textContent = formatDatePl(idea.created_at);
                header.appendChild(dateEl);
            }

            li.appendChild(header);

            const titleEl = document.createElement('h3');
            titleEl.className = 'idea-title';
            titleEl.textContent = idea.title;
            li.appendChild(titleEl);

            if (idea.note) {
                const noteEl = document.createElement('p');
                noteEl.className = 'idea-note';
                noteEl.textContent = idea.note;
                li.appendChild(noteEl);
            }

            const footer = document.createElement('div');
            footer.className = 'idea-footer';

            const linkEl = createLinkElement(idea.link);
            if (linkEl) {
                footer.appendChild(linkEl);
            }

            const actions = document.createElement('div');
            actions.className = 'idea-actions';

            const deleteBtn = document.createElement('button');
            deleteBtn.type = 'button';
            deleteBtn.className = 'btn btn-danger-outline btn-sm';
            deleteBtn.textContent = 'Usuń';

            deleteBtn.addEventListener('click', () => {
                showIdeaDeleteConfirmation(actions, idea.id);
            });

            actions.appendChild(deleteBtn);
            footer.appendChild(actions);
            li.appendChild(footer);

            dom.myIdeasList.appendChild(li);
        }
    }

    function showIdeaDeleteConfirmation(actionsContainer, ideaId) {
        actionsContainer.replaceChildren();

        const promptText = document.createElement('span');
        promptText.className = 'confirm-prompt';
        promptText.textContent = 'Na pewno?';

        const confirmBtn = document.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.className = 'btn btn-danger btn-sm';
        confirmBtn.textContent = 'Tak, usuń';

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn btn-outline btn-sm';
        cancelBtn.textContent = 'Anuluj';

        cancelBtn.addEventListener('click', () => {
            renderMyIdeas();
        });

        confirmBtn.addEventListener('click', async () => {
            confirmBtn.disabled = true;
            cancelBtn.disabled = true;
            confirmBtn.textContent = 'Usuwanie...';
            await handleDeleteIdea(ideaId);
        });

        actionsContainer.appendChild(promptText);
        actionsContainer.appendChild(confirmBtn);
        actionsContainer.appendChild(cancelBtn);
    }

    function renderDashboard(data) {
        state.participant = data.participant;
        state.familyMembers = Array.isArray(data.family_members) ? data.family_members : [];
        state.ideasForAssigned = Array.isArray(data.ideas_for_assigned) ? data.ideas_for_assigned : [];
        state.myIdeas = Array.isArray(data.my_ideas) ? data.my_ideas : [];

        dom.greetingName.textContent = state.participant.name;
        dom.assignedName.textContent = state.participant.assigned_to;

        applyRevealMask();
        renderRecipientSelect();
        renderAssignedIdeas();
        renderMyIdeas();
    }

    async function authenticateParticipant(name, rawPin, { fromStorage = false } = {}) {
        const pin = normalizePin(rawPin);
        hideAlert(dom.loginError);
        hideAlert(dom.dashboardError);

        if (!name || pin.length < 4 || pin.length > 12) {
            if (fromStorage) {
                safeClearSession();
                renderLoginView();
                setView('login');
                return false;
            }
            showAlert(dom.loginError, 'Wybierz swoje imię i wpisz PIN (4–12 znaków).');
            return false;
        }

        try {
            const data = await fetchDashboard(name, pin);
            if (!data || !data.participant) {
                safeClearSession();
                await fetchBootstrap().catch(() => {});
                renderLoginView(name);
                setView('login');
                const message = fromStorage
                    ? 'Zapisana sesja wygasła (np. po nowym losowaniu lub resecie PIN-u). Zaloguj się ponownie.'
                    : 'Niepoprawny PIN dla wybranej osoby.';
                showAlert(dom.loginError, message);
                return false;
            }

            state.session = { name: data.participant.name, pin };
            state.isMasked = false;
            safeSaveSession(data.participant.name, pin);

            renderDashboard(data);
            setView('dashboard');
            return true;
        } catch (err) {
            if (fromStorage) {
                renderLoginView();
                setView('login');
            }
            showAlert(dom.loginError, mapBackendError(err));
            return false;
        }
    }

    async function handleLoginSubmit(event) {
        event.preventDefault();
        hideAlert(dom.loginError);

        const selected = getSelectedBootstrapParticipant();
        if (!selected) {
            showAlert(dom.loginError, 'Wybierz swoje imię z listy.');
            dom.loginName.focus();
            return;
        }

        const pin = normalizePin(dom.pinInput.value);
        if (pin.length < 4 || pin.length > 12) {
            showAlert(dom.loginError, 'PIN musi mieć od 4 do 12 znaków.');
            dom.pinInput.focus();
            return;
        }

        if (!selected.has_pin) {
            const pinConfirm = normalizePin(dom.pinConfirmInput.value);
            if (pin !== pinConfirm) {
                showAlert(dom.loginError, 'Wpisane PIN-y nie są takie same.');
                dom.pinConfirmInput.focus();
                return;
            }

            setButtonLoading(dom.loginSubmit, true, 'Zapisywanie PIN-u...', 'Ustaw PIN i zobacz losowanie');
            try {
                const { data, error } = await state.supabase.rpc('claim_participant_pin', {
                    p_name: selected.name,
                    p_pin: pin
                });
                if (error) {
                    throw error;
                }
                if (!data || !data.participant) {
                    throw new Error('INVALID_PIN');
                }

                state.session = { name: data.participant.name, pin };
                state.isMasked = false;
                safeSaveSession(data.participant.name, pin);
                dom.loginForm.reset();

                renderDashboard(data);
                setView('dashboard');
            } catch (err) {
                const msg = mapBackendError(err);
                if (String((err && err.message) || '').includes('PIN_ALREADY_SET')) {
                    await fetchBootstrap().catch(() => {});
                    renderLoginView(selected.name);
                }
                showAlert(dom.loginError, msg);
            } finally {
                updateLoginFieldsForSelection();
            }
            return;
        }

        setButtonLoading(dom.loginSubmit, true, 'Logowanie...', 'Zobacz moje losowanie');
        try {
            const ok = await authenticateParticipant(selected.name, pin);
            if (ok) {
                dom.loginForm.reset();
            }
        } finally {
            if (!state.session.name) {
                updateLoginFieldsForSelection();
            }
        }
    }

    async function refreshDashboardData() {
        if (!state.session.name || !state.session.pin) return;
        hideAlert(dom.dashboardError);
        setButtonLoading(dom.refreshBtn, true, 'Odświeżanie...', 'Odśwież');

        try {
            const data = await fetchDashboard(state.session.name, state.session.pin);
            if (!data || !data.participant) {
                await logoutParticipant('Twoja sesja nie jest już aktywna. Zaloguj się ponownie.');
                return;
            }
            renderDashboard(data);
        } catch (err) {
            showAlert(dom.dashboardError, mapBackendError(err));
        } finally {
            setButtonLoading(dom.refreshBtn, false, 'Odświeżanie...', 'Odśwież');
        }
    }

    async function handleAddIdeaSubmit(event) {
        event.preventDefault();
        hideAlert(dom.addIdeaFeedback);
        hideAlert(dom.dashboardError);

        const recipient = dom.ideaRecipient.value.trim();
        const title = dom.ideaTitle.value.trim();
        const linkCheck = normalizeOptionalHttpUrl(dom.ideaLink.value);
        const note = dom.ideaNote.value.trim();

        if (!recipient) {
            showAlert(dom.addIdeaFeedback, 'Wybierz osobę z listy.', 'error');
            dom.ideaRecipient.focus();
            return;
        }
        if (!title) {
            showAlert(dom.addIdeaFeedback, 'Wpisz nazwę lub opis pomysłu na prezent.', 'error');
            dom.ideaTitle.focus();
            return;
        }
        if (title.length > 200) {
            showAlert(dom.addIdeaFeedback, 'Nazwa pomysłu może mieć maksymalnie 200 znaków.', 'error');
            dom.ideaTitle.focus();
            return;
        }
        if (!linkCheck.valid) {
            showAlert(
                dom.addIdeaFeedback,
                'Podaj poprawny adres strony zaczynający się od https:// lub http:// (albo zostaw puste pole).',
                'error'
            );
            dom.ideaLink.focus();
            return;
        }
        if (note.length > 1000) {
            showAlert(dom.addIdeaFeedback, 'Uwaga może mieć maksymalnie 1000 znaków.', 'error');
            dom.ideaNote.focus();
            return;
        }

        setButtonLoading(dom.addIdeaSubmit, true, 'Zapisywanie...', 'Zapisz pomysł');

        try {
            const { error } = await state.supabase.rpc('add_gift_idea', {
                p_name: state.session.name,
                p_pin: state.session.pin,
                p_recipient: recipient,
                p_title: title,
                p_link: linkCheck.value,
                p_note: note || null
            });

            if (error) {
                throw error;
            }

            dom.addIdeaForm.reset();
            const updatedData = await fetchDashboard(state.session.name, state.session.pin);
            if (updatedData && updatedData.participant) {
                renderDashboard(updatedData);
            }

            showAlert(dom.addIdeaFeedback, `Dodano pomysł dla: ${recipient}.`, 'success');
        } catch (err) {
            const msg = mapBackendError(err);
            if (String((err && err.message) || '').includes('INVALID_PIN')) {
                await logoutParticipant(msg);
                return;
            }
            showAlert(dom.addIdeaFeedback, msg, 'error');
        } finally {
            setButtonLoading(dom.addIdeaSubmit, false, 'Zapisywanie...', 'Zapisz pomysł');
        }
    }

    async function handleDeleteIdea(ideaId) {
        hideAlert(dom.myIdeasFeedback);
        hideAlert(dom.dashboardError);

        try {
            const { data: deleted, error } = await state.supabase.rpc('delete_gift_idea', {
                p_name: state.session.name,
                p_pin: state.session.pin,
                p_idea_id: ideaId
            });

            if (error) {
                throw error;
            }

            const updatedData = await fetchDashboard(state.session.name, state.session.pin);
            if (updatedData && updatedData.participant) {
                renderDashboard(updatedData);
            }

            if (deleted) {
                showAlert(dom.myIdeasFeedback, 'Pomysł został usunięty.', 'success');
            } else {
                showAlert(dom.myIdeasFeedback, 'Ten pomysł został już wcześniej usunięty.', 'warning');
            }
        } catch (err) {
            const msg = mapBackendError(err);
            if (String((err && err.message) || '').includes('INVALID_PIN')) {
                await logoutParticipant(msg);
                return;
            }
            showAlert(dom.myIdeasFeedback, msg, 'error');
            renderMyIdeas();
        }
    }

    async function logoutParticipant(optionalMessage) {
        state.session = { name: null, pin: null };
        state.participant = null;
        state.familyMembers = [];
        state.ideasForAssigned = [];
        state.myIdeas = [];
        state.isMasked = false;

        safeClearSession();

        dom.greetingName.textContent = '...';
        dom.assignedName.textContent = '...';
        dom.assignedIdeasList.replaceChildren();
        dom.myIdeasList.replaceChildren();
        dom.ideaRecipient.replaceChildren();
        dom.addIdeaForm.reset();
        dom.loginForm.reset();

        hideAlert(dom.dashboardError);
        hideAlert(dom.addIdeaFeedback);
        hideAlert(dom.myIdeasFeedback);

        await fetchBootstrap().catch(() => {});
        renderLoginView();
        setView('login');

        if (optionalMessage) {
            showAlert(dom.loginError, optionalMessage, 'error');
        } else {
            hideAlert(dom.loginError);
        }
    }

    // ========================================================================
    // PANEL ORGANIZATORA
    // ========================================================================

    function parseNamesTextarea(rawText) {
        const lines = String(rawText || '')
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean);
        return lines;
    }

    function parseExclusionsTextarea(rawText) {
        const lines = String(rawText || '')
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean);

        const exclusions = [];
        for (const line of lines) {
            const parts = line
                .split(/\s*[-–—,;]\s*/)
                .map((part) => part.trim())
                .filter(Boolean);

            if (parts.length !== 2) {
                throw new Error(
                    `Nieprawidłowy zapis wykluczenia: "${line}". Użyj formatu: Imię1 - Imię2`
                );
            }
            exclusions.push([parts[0], parts[1]]);
        }
        return exclusions;
    }

    function renderAdminViewState() {
        hideAlert(dom.adminSetupError);
        hideAlert(dom.adminLoginError);

        if (!state.bootstrap.adminConfigured) {
            dom.adminSetupCard.hidden = false;
            dom.adminLoginCard.hidden = true;
            dom.adminPanelContent.hidden = true;
            dom.adminLogoutBtn.hidden = true;
            return;
        }

        if (!state.admin.password) {
            dom.adminSetupCard.hidden = true;
            dom.adminLoginCard.hidden = false;
            dom.adminPanelContent.hidden = true;
            dom.adminLogoutBtn.hidden = true;
            return;
        }

        dom.adminSetupCard.hidden = true;
        dom.adminLoginCard.hidden = true;
        dom.adminPanelContent.hidden = false;
        dom.adminLogoutBtn.hidden = false;
    }

    function resetAdminDrawActions() {
        dom.adminDrawActions.replaceChildren(dom.adminDrawSubmit);
        dom.adminDrawSubmit.disabled = false;
    }

    function resetAdminClearIdeasActions() {
        dom.adminClearIdeasActions.replaceChildren(dom.adminClearIdeasBtn);
        dom.adminClearIdeasBtn.disabled = false;
    }

    function renderAdminParticipants() {
        const status = state.admin.status;
        if (!status) return;

        dom.adminIdeasCount.textContent = String(status.ideas_count || 0);
        dom.adminLastDraw.textContent = status.last_draw_at
            ? `Ostatnie losowanie: ${formatDatePl(status.last_draw_at)}`
            : 'Brak wykonanego losowania.';

        const participants = Array.isArray(status.participants) ? status.participants : [];
        dom.adminParticipantsList.replaceChildren();

        if (participants.length === 0) {
            dom.adminParticipantsList.hidden = true;
            dom.adminParticipantsEmpty.hidden = false;
            return;
        }

        dom.adminParticipantsEmpty.hidden = true;
        dom.adminParticipantsList.hidden = false;

        // Podpowiedz obecne imiona w polu nowego losowania tylko jeśli textarea jest puste
        if (!dom.adminNamesInput.value.trim()) {
            dom.adminNamesInput.value = participants.map((p) => p.name).join('\n');
        }

        for (const p of participants) {
            const li = document.createElement('li');
            li.className = 'admin-participant-row';

            const main = document.createElement('div');
            main.className = 'admin-participant-main';

            const nameEl = document.createElement('span');
            nameEl.className = 'admin-participant-name';
            nameEl.textContent = p.name;
            main.appendChild(nameEl);

            const badge = document.createElement('span');
            badge.className = `status-pill ${p.has_pin ? 'status-pill-ready' : 'status-pill-pending'}`;
            badge.textContent = p.has_pin ? 'PIN ustawiony' : 'Oczekuje na PIN';
            main.appendChild(badge);

            li.appendChild(main);

            if (p.has_pin) {
                const actions = document.createElement('div');
                actions.className = 'action-row';

                const resetBtn = document.createElement('button');
                resetBtn.type = 'button';
                resetBtn.className = 'btn btn-outline btn-sm';
                resetBtn.textContent = 'Zresetuj PIN';

                resetBtn.addEventListener('click', () => {
                    showAdminPinResetConfirmation(actions, p.name);
                });

                actions.appendChild(resetBtn);
                li.appendChild(actions);
            }

            dom.adminParticipantsList.appendChild(li);
        }
    }

    function showAdminPinResetConfirmation(container, participantName) {
        container.replaceChildren();

        const prompt = document.createElement('span');
        prompt.className = 'confirm-prompt';
        prompt.textContent = `Zresetować PIN dla ${participantName}?`;

        const yesBtn = document.createElement('button');
        yesBtn.type = 'button';
        yesBtn.className = 'btn btn-danger btn-sm';
        yesBtn.textContent = 'Tak, resetuj';

        const noBtn = document.createElement('button');
        noBtn.type = 'button';
        noBtn.className = 'btn btn-outline btn-sm';
        noBtn.textContent = 'Anuluj';

        noBtn.addEventListener('click', () => {
            renderAdminParticipants();
        });

        yesBtn.addEventListener('click', async () => {
            yesBtn.disabled = true;
            noBtn.disabled = true;
            yesBtn.textContent = 'Resetowanie...';
            await handleAdminResetParticipantPin(participantName);
        });

        container.appendChild(prompt);
        container.appendChild(yesBtn);
        container.appendChild(noBtn);
    }

    async function fetchAdminStatus() {
        const { data, error } = await state.supabase.rpc('admin_get_status', {
            p_admin_password: state.admin.password
        });
        if (error) {
            throw error;
        }
        state.admin.status = data;
        renderAdminParticipants();
        return data;
    }

    async function openAdminView() {
        hideAlert(dom.adminGlobalFeedback);
        hideAlert(dom.adminDrawFeedback);
        hideAlert(dom.adminClearIdeasFeedback);
        hideAlert(dom.adminParticipantsFeedback);
        resetAdminDrawActions();
        resetAdminClearIdeasActions();

        try {
            await fetchBootstrap();
        } catch {
            // Jeśli bootstrap nie powiódł się, używamy ostatniego stanu
        }

        renderAdminViewState();
        setView('admin');

        if (state.admin.password) {
            try {
                await fetchAdminStatus();
            } catch (err) {
                state.admin.password = null;
                state.admin.status = null;
                renderAdminViewState();
                showAlert(dom.adminLoginError, mapBackendError(err));
            }
        }
    }

    async function closeAdminView() {
        await fetchBootstrap().catch(() => {});
        if (state.session.name && state.session.pin) {
            try {
                const data = await fetchDashboard(state.session.name, state.session.pin);
                if (data && data.participant) {
                    renderDashboard(data);
                    setView('dashboard');
                    return;
                }
            } catch {
                // Jeśli sesja wygasła (np. po resecie losowania), przejdź do ekranu logowania
            }
            safeClearSession();
            state.session = { name: null, pin: null };
        }
        renderLoginView();
        setView('login');
    }

    function logoutAdmin() {
        state.admin.password = null;
        state.admin.status = null;
        dom.adminLoginForm.reset();
        dom.adminSetupForm.reset();
        resetAdminDrawActions();
        resetAdminClearIdeasActions();
        renderAdminViewState();
    }

    async function handleAdminSetupSubmit(event) {
        event.preventDefault();
        hideAlert(dom.adminSetupError);

        const password = dom.adminNewPassword.value;
        const confirm = dom.adminNewPasswordConfirm.value;

        if (password.length < 6 || password.length > 100) {
            showAlert(dom.adminSetupError, 'Hasło powinno mieć od 6 do 100 znaków.');
            dom.adminNewPassword.focus();
            return;
        }
        if (password !== confirm) {
            showAlert(dom.adminSetupError, 'Hasła nie są takie same.');
            dom.adminNewPasswordConfirm.focus();
            return;
        }

        setButtonLoading(dom.adminSetupSubmit, true, 'Zapisywanie...', 'Zapisz hasło i otwórz panel');
        try {
            const { error } = await state.supabase.rpc('admin_setup_password', {
                p_new_password: password
            });
            if (error) {
                throw error;
            }

            state.bootstrap.adminConfigured = true;
            state.admin.password = password;
            dom.adminSetupForm.reset();

            await fetchAdminStatus();
            renderAdminViewState();
            showAlert(dom.adminGlobalFeedback, 'Hasło organizatora zostało ustawione.', 'success');
        } catch (err) {
            if (String((err && err.message) || '').includes('ADMIN_ALREADY_CONFIGURED')) {
                await fetchBootstrap().catch(() => {});
                renderAdminViewState();
                showAlert(dom.adminLoginError, mapBackendError(err));
                return;
            }
            showAlert(dom.adminSetupError, mapBackendError(err));
        } finally {
            setButtonLoading(dom.adminSetupSubmit, false, 'Zapisywanie...', 'Zapisz hasło i otwórz panel');
        }
    }

    async function handleAdminLoginSubmit(event) {
        event.preventDefault();
        hideAlert(dom.adminLoginError);

        const password = dom.adminLoginPassword.value;
        if (!password) {
            showAlert(dom.adminLoginError, 'Wpisz hasło organizatora.');
            dom.adminLoginPassword.focus();
            return;
        }

        setButtonLoading(dom.adminLoginSubmit, true, 'Sprawdzanie...', 'Wejdź do panelu');
        try {
            state.admin.password = password;
            await fetchAdminStatus();
            dom.adminLoginForm.reset();
            renderAdminViewState();
        } catch (err) {
            state.admin.password = null;
            state.admin.status = null;
            showAlert(dom.adminLoginError, mapBackendError(err));
        } finally {
            setButtonLoading(dom.adminLoginSubmit, false, 'Sprawdzanie...', 'Wejdź do panelu');
        }
    }

    async function executeAdminDraw(names, exclusions, clearIdeas, keepPins) {
        hideAlert(dom.adminDrawFeedback);
        hideAlert(dom.adminGlobalFeedback);

        try {
            const { data, error } = await state.supabase.rpc('admin_reset_and_draw', {
                p_admin_password: state.admin.password,
                p_names: names,
                p_exclusions: exclusions,
                p_clear_ideas: clearIdeas,
                p_keep_pins: keepPins
            });
            if (error) {
                throw error;
            }

            await Promise.all([
                fetchBootstrap(),
                fetchAdminStatus()
            ]);

            resetAdminDrawActions();
            const count = data && data.count ? data.count : names.length;
            showAlert(
                dom.adminDrawFeedback,
                `Gotowe! Wylosowano nowe pary dla ${count} osób. Uczestnicy mogą już wejść na stronę i ustawić swoje PIN-y.`,
                'success'
            );
        } catch (err) {
            resetAdminDrawActions();
            if (String((err && err.message) || '').includes('INVALID_ADMIN_PASSWORD')) {
                logoutAdmin();
                showAlert(dom.adminLoginError, mapBackendError(err));
                return;
            }
            showAlert(dom.adminDrawFeedback, mapBackendError(err), 'error');
        }
    }

    function handleAdminDrawFormSubmit(event) {
        event.preventDefault();
        hideAlert(dom.adminDrawFeedback);

        const names = parseNamesTextarea(dom.adminNamesInput.value);
        if (names.length < 2) {
            showAlert(dom.adminDrawFeedback, 'Wpisz co najmniej 2 uczestników (po jednym imieniu w linii).');
            dom.adminNamesInput.focus();
            return;
        }

        let exclusions = [];
        try {
            exclusions = parseExclusionsTextarea(dom.adminExclusionsInput.value);
        } catch (parseErr) {
            showAlert(dom.adminDrawFeedback, parseErr.message);
            dom.adminExclusionsInput.focus();
            return;
        }

        const clearIdeas = dom.adminClearIdeasCheckbox.checked;
        const keepPins = dom.adminKeepPinsCheckbox.checked;

        // Jeśli istnieje już poprzednie losowanie, poproś o potwierdzenie w 2 krokach
        const hasExistingDraw =
            state.admin.status &&
            Array.isArray(state.admin.status.participants) &&
            state.admin.status.participants.length > 0;

        if (!hasExistingDraw) {
            dom.adminDrawSubmit.disabled = true;
            setButtonLoading(dom.adminDrawSubmit, true, 'Losowanie...', 'Wykonaj nowe losowanie');
            executeAdminDraw(names, exclusions, clearIdeas, keepPins).finally(() => {
                setButtonLoading(dom.adminDrawSubmit, false, 'Losowanie...', 'Wykonaj nowe losowanie');
            });
            return;
        }

        dom.adminDrawActions.replaceChildren();

        const warn = document.createElement('span');
        warn.className = 'confirm-prompt';
        warn.textContent = clearIdeas
            ? 'To nadpisze obecne pary i usunie pomysły. Kontynuować?'
            : 'To nadpisze obecne pary (pomysły zostaną zachowane). Kontynuować?';

        const confirmBtn = document.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.className = 'btn btn-danger btn-sm';
        confirmBtn.textContent = 'Tak, wylosuj na nowo';

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn btn-outline btn-sm';
        cancelBtn.textContent = 'Anuluj';

        cancelBtn.addEventListener('click', () => {
            resetAdminDrawActions();
        });

        confirmBtn.addEventListener('click', async () => {
            confirmBtn.disabled = true;
            cancelBtn.disabled = true;
            confirmBtn.textContent = 'Losowanie...';
            await executeAdminDraw(names, exclusions, clearIdeas, keepPins);
        });

        dom.adminDrawActions.appendChild(warn);
        dom.adminDrawActions.appendChild(confirmBtn);
        dom.adminDrawActions.appendChild(cancelBtn);
    }

    function handleAdminClearIdeasClick() {
        hideAlert(dom.adminClearIdeasFeedback);
        dom.adminClearIdeasActions.replaceChildren();

        const prompt = document.createElement('span');
        prompt.className = 'confirm-prompt';
        prompt.textContent = 'Usunąć wszystkie pomysły z bazy?';

        const confirmBtn = document.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.className = 'btn btn-danger btn-sm';
        confirmBtn.textContent = 'Tak, usuń wszystkie';

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn btn-outline btn-sm';
        cancelBtn.textContent = 'Anuluj';

        cancelBtn.addEventListener('click', () => {
            resetAdminClearIdeasActions();
        });

        confirmBtn.addEventListener('click', async () => {
            confirmBtn.disabled = true;
            cancelBtn.disabled = true;
            confirmBtn.textContent = 'Czyszczenie...';
            try {
                const { data: deletedCount, error } = await state.supabase.rpc('admin_clear_gift_ideas', {
                    p_admin_password: state.admin.password
                });
                if (error) {
                    throw error;
                }
                await fetchAdminStatus();
                resetAdminClearIdeasActions();
                showAlert(
                    dom.adminClearIdeasFeedback,
                    `Usunięto pomysły z bazy (liczba usuniętych wpisów: ${deletedCount || 0}).`,
                    'success'
                );
            } catch (err) {
                resetAdminClearIdeasActions();
                if (String((err && err.message) || '').includes('INVALID_ADMIN_PASSWORD')) {
                    logoutAdmin();
                    showAlert(dom.adminLoginError, mapBackendError(err));
                    return;
                }
                showAlert(dom.adminClearIdeasFeedback, mapBackendError(err), 'error');
            }
        });

        dom.adminClearIdeasActions.appendChild(prompt);
        dom.adminClearIdeasActions.appendChild(confirmBtn);
        dom.adminClearIdeasActions.appendChild(cancelBtn);
    }

    async function handleAdminResetParticipantPin(participantName) {
        hideAlert(dom.adminParticipantsFeedback);
        try {
            const { error } = await state.supabase.rpc('admin_reset_participant_pin', {
                p_admin_password: state.admin.password,
                p_participant_name: participantName
            });
            if (error) {
                throw error;
            }
            await Promise.all([
                fetchBootstrap(),
                fetchAdminStatus()
            ]);
            showAlert(
                dom.adminParticipantsFeedback,
                `Zresetowano PIN dla: ${participantName}. Ta osoba może teraz ustawić nowy PIN przy logowaniu.`,
                'success'
            );
        } catch (err) {
            if (String((err && err.message) || '').includes('INVALID_ADMIN_PASSWORD')) {
                logoutAdmin();
                showAlert(dom.adminLoginError, mapBackendError(err));
                return;
            }
            showAlert(dom.adminParticipantsFeedback, mapBackendError(err), 'error');
            renderAdminParticipants();
        }
    }

    function bindEvents() {
        dom.loginName.addEventListener('change', updateLoginFieldsForSelection);
        dom.togglePinVisibility.addEventListener('click', () => {
            state.pinVisible = !state.pinVisible;
            applyPinVisibility();
        });
        dom.loginForm.addEventListener('submit', handleLoginSubmit);

        dom.refreshBtn.addEventListener('click', refreshDashboardData);
        dom.logoutBtn.addEventListener('click', () => {
            logoutParticipant();
        });
        dom.toggleRevealBtn.addEventListener('click', () => {
            state.isMasked = !state.isMasked;
            applyRevealMask();
        });
        dom.addIdeaForm.addEventListener('submit', handleAddIdeaSubmit);

        dom.openAdminBtn.addEventListener('click', openAdminView);
        dom.adminBackBtn.addEventListener('click', closeAdminView);
        dom.adminLogoutBtn.addEventListener('click', logoutAdmin);
        dom.adminSetupForm.addEventListener('submit', handleAdminSetupSubmit);
        dom.adminLoginForm.addEventListener('submit', handleAdminLoginSubmit);
        dom.adminDrawForm.addEventListener('submit', handleAdminDrawFormSubmit);
        dom.adminClearIdeasBtn.addEventListener('click', handleAdminClearIdeasClick);
        dom.adminRefreshBtn.addEventListener('click', async () => {
            hideAlert(dom.adminParticipantsFeedback);
            try {
                await fetchAdminStatus();
            } catch (err) {
                if (String((err && err.message) || '').includes('INVALID_ADMIN_PASSWORD')) {
                    logoutAdmin();
                    showAlert(dom.adminLoginError, mapBackendError(err));
                    return;
                }
                showAlert(dom.adminParticipantsFeedback, mapBackendError(err));
            }
        });
    }

    async function init() {
        cacheDom();

        if (!isConfigValid()) {
            showConfigWarning(
                'Uzupełnij SUPABASE_URL oraz SUPABASE_ANON_KEY w pliku config.js przed uruchomieniem losowania.'
            );
            setView('login');
            return;
        }

        if (!window.supabase || typeof window.supabase.createClient !== 'function') {
            showConfigWarning(
                'Nie udało się załadować biblioteki @supabase/supabase-js z CDN. Sprawdź połączenie z internetem i odśwież stronę.'
            );
            setView('login');
            return;
        }

        state.supabase = window.supabase.createClient(
            window.SANTA_CONFIG.SUPABASE_URL.trim(),
            window.SANTA_CONFIG.SUPABASE_ANON_KEY.trim(),
            {
                auth: {
                    persistSession: false,
                    autoRefreshToken: false
                }
            }
        );

        bindEvents();
        applyPinVisibility();

        dom.loadingText.textContent = 'Ładowanie losowania...';
        setView('loading');

        try {
            await fetchBootstrap();
        } catch (err) {
            showConfigWarning(
                'Nie udało się połączyć z bazą Supabase lub brakuje zaktualizowanego schematu SQL (schema.sql).'
            );
            setView('login');
            showAlert(dom.loginError, mapBackendError(err));
            return;
        }

        const urlParams = new URLSearchParams(window.location.search);
        const urlName = (urlParams.get('osoba') || urlParams.get('name') || '').trim();
        const stored = safeLoadSession();

        if (stored && state.bootstrap.hasDraw) {
            dom.loadingText.textContent = 'Przywracanie Twojej sesji...';
            await authenticateParticipant(stored.name, stored.pin, { fromStorage: true });
            return;
        }

        if (stored && !state.bootstrap.hasDraw) {
            safeClearSession();
        }

        renderLoginView(urlName);
        setView('login');
    }

    document.addEventListener('DOMContentLoaded', init);
})();
