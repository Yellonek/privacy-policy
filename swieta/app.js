(() => {
    'use strict';

    const STORAGE_PIN_KEY = 'secret_santa_pin_v1';

    const state = {
        supabase: null,
        pin: null,
        participant: null,
        familyMembers: [],
        ideasForAssigned: [],
        myIdeas: [],
        isMasked: false
    };

    const dom = {};

    function cacheDom() {
        dom.configWarning = document.getElementById('config-warning');
        dom.configWarningText = document.getElementById('config-warning-text');

        dom.loadingView = document.getElementById('loading-view');
        dom.loadingText = document.getElementById('loading-text');

        dom.loginView = document.getElementById('login-view');
        dom.loginForm = document.getElementById('login-form');
        dom.pinInput = document.getElementById('pin-input');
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

    function safeSavePin(pin) {
        try {
            window.localStorage.setItem(STORAGE_PIN_KEY, pin);
        } catch {
            // Ignorujemy brak dostępu do localStorage (np. tryb prywatny)
        }
    }

    function safeLoadPin() {
        try {
            return normalizePin(window.localStorage.getItem(STORAGE_PIN_KEY));
        } catch {
            return '';
        }
    }

    function safeClearPin() {
        try {
            window.localStorage.removeItem(STORAGE_PIN_KEY);
        } catch {
            // Ignorujemy brak dostępu do localStorage
        }
    }

    function stripPinFromUrl() {
        try {
            const url = new URL(window.location.href);
            if (!url.searchParams.has('pin')) {
                return;
            }
            url.searchParams.delete('pin');
            const remainingSearch = url.searchParams.toString();
            const cleanUrl = `${url.pathname}${remainingSearch ? `?${remainingSearch}` : ''}${url.hash}`;
            window.history.replaceState({}, document.title, cleanUrl);
        } catch {
            // Ignorujemy błędy History API
        }
    }

    function mapBackendError(err) {
        const msg = String((err && err.message) || '');
        if (msg.includes('INVALID_PIN')) {
            return 'Sesja wygasła lub PIN jest niepoprawny. Zaloguj się ponownie.';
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
        return 'Wystąpił problem z połączeniem z bazą danych. Spróbuj ponownie za chwilę.';
    }

    async function fetchDashboard(pin) {
        const { data, error } = await state.supabase.rpc('get_santa_dashboard', {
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
                showDeleteConfirmation(actions, idea.id);
            });

            actions.appendChild(deleteBtn);
            footer.appendChild(actions);
            li.appendChild(footer);

            dom.myIdeasList.appendChild(li);
        }
    }

    function showDeleteConfirmation(actionsContainer, ideaId) {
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

    async function authenticateWithPin(rawPin, { fromUrl = false, fromStorage = false } = {}) {
        const pin = normalizePin(rawPin);
        hideAlert(dom.loginError);
        hideAlert(dom.dashboardError);

        if (pin.length < 4 || pin.length > 12) {
            if (fromStorage) {
                safeClearPin();
                setView('login');
                return false;
            }
            setView('login');
            showAlert(dom.loginError, 'PIN powinien mieć od 4 do 12 znaków.');
            return false;
        }

        try {
            const data = await fetchDashboard(pin);
            if (!data || !data.participant) {
                safeClearPin();
                setView('login');
                const message = fromUrl
                    ? 'PIN z linku jest niepoprawny lub nie istnieje w bazie.'
                    : fromStorage
                        ? 'Zapisany PIN wygasł lub został zmieniony. Wpisz swój aktualny PIN.'
                        : 'Nie znaleziono uczestnika dla podanego PIN-u. Sprawdź kod i spróbuj ponownie.';
                showAlert(dom.loginError, message);
                return false;
            }

            state.pin = pin;
            state.isMasked = false;
            safeSavePin(pin);
            if (fromUrl) {
                stripPinFromUrl();
            }

            renderDashboard(data);
            setView('dashboard');
            return true;
        } catch (err) {
            if (fromStorage || fromUrl) {
                setView('login');
            }
            showAlert(dom.loginError, mapBackendError(err));
            return false;
        }
    }

    async function refreshDashboardData() {
        if (!state.pin) return;
        hideAlert(dom.dashboardError);
        setButtonLoading(dom.refreshBtn, true, 'Odświeżanie...', 'Odśwież');

        try {
            const data = await fetchDashboard(state.pin);
            if (!data || !data.participant) {
                logoutUser('Twój PIN nie jest już aktywny. Zaloguj się ponownie.');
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
                p_pin: state.pin,
                p_recipient: recipient,
                p_title: title,
                p_link: linkCheck.value,
                p_note: note || null
            });

            if (error) {
                throw error;
            }

            dom.addIdeaForm.reset();
            const updatedData = await fetchDashboard(state.pin);
            if (updatedData && updatedData.participant) {
                renderDashboard(updatedData);
            }

            showAlert(dom.addIdeaFeedback, `Dodano pomysł dla: ${recipient}.`, 'success');
        } catch (err) {
            const msg = mapBackendError(err);
            if (String((err && err.message) || '').includes('INVALID_PIN')) {
                logoutUser(msg);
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
                p_pin: state.pin,
                p_idea_id: ideaId
            });

            if (error) {
                throw error;
            }

            const updatedData = await fetchDashboard(state.pin);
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
                logoutUser(msg);
                return;
            }
            showAlert(dom.myIdeasFeedback, msg, 'error');
            renderMyIdeas();
        }
    }

    function logoutUser(optionalMessage) {
        state.pin = null;
        state.participant = null;
        state.familyMembers = [];
        state.ideasForAssigned = [];
        state.myIdeas = [];
        state.isMasked = false;

        safeClearPin();
        stripPinFromUrl();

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

        setView('login');

        if (optionalMessage) {
            showAlert(dom.loginError, optionalMessage, 'error');
        } else {
            hideAlert(dom.loginError);
        }

        dom.pinInput.focus();
    }

    function bindEvents() {
        dom.loginForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            const rawPin = dom.pinInput.value;
            setButtonLoading(dom.loginSubmit, true, 'Logowanie...', 'Zobacz moje losowanie');
            try {
                await authenticateWithPin(rawPin);
            } finally {
                setButtonLoading(dom.loginSubmit, false, 'Logowanie...', 'Zobacz moje losowanie');
            }
        });

        dom.refreshBtn.addEventListener('click', () => {
            refreshDashboardData();
        });

        dom.logoutBtn.addEventListener('click', () => {
            logoutUser();
        });

        dom.toggleRevealBtn.addEventListener('click', () => {
            state.isMasked = !state.isMasked;
            applyRevealMask();
        });

        dom.addIdeaForm.addEventListener('submit', handleAddIdeaSubmit);
    }

    async function init() {
        cacheDom();

        if (!isConfigValid()) {
            showConfigWarning(
                'Uzupełnij SUPABASE_URL oraz SUPABASE_ANON_KEY w pliku config.js przed uruchomieniem losowania.'
            );
            dom.loginSubmit.disabled = true;
            setView('login');
            return;
        }

        if (!window.supabase || typeof window.supabase.createClient !== 'function') {
            showConfigWarning(
                'Nie udało się załadować biblioteki @supabase/supabase-js z CDN. Sprawdź połączenie z internetem i odśwież stronę.'
            );
            dom.loginSubmit.disabled = true;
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

        const urlParams = new URLSearchParams(window.location.search);
        const urlPin = normalizePin(urlParams.get('pin'));
        const storedPin = safeLoadPin();

        if (urlPin) {
            dom.loadingText.textContent = 'Logowanie za pomocą linku z PIN-em...';
            setView('loading');
            await authenticateWithPin(urlPin, { fromUrl: true });
            return;
        }

        if (storedPin) {
            dom.loadingText.textContent = 'Przywracanie Twojej sesji...';
            setView('loading');
            await authenticateWithPin(storedPin, { fromStorage: true });
            return;
        }

        setView('login');
    }

    document.addEventListener('DOMContentLoaded', init);
})();
