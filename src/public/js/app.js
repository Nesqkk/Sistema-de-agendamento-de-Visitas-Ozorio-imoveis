(() => {
  const root = document.querySelector('.page[data-ref]');
  if (!root) return;

  const ref = root.dataset.ref || 'atendimento';
  const selectedCode = root.dataset.selectedCode || '';
  const rescheduleToken = root.dataset.rescheduleToken || '';
  const cards = [...document.querySelectorAll('.property-card')];
  const dateInput = document.querySelector('#visitDate');
  const slotsEl = document.querySelector('#slots');
  const selectedText = document.querySelector('#selectedPropertyText');
  const form = document.querySelector('#clientForm');
  const button = document.querySelector('#confirmButton');
  const message = document.querySelector('#formMessage');
  const buttonLabel = button.textContent;
  let propertyId = '';
  let selectedSlot = null;
  let query;

  function hint(text) {
    const label = document.createElement('span');
    label.className = 'muted';
    label.textContent = text;
    slotsEl.replaceChildren(label);
  }

  function slotButton(slot) {
    const el = document.createElement('button');
    el.type = 'button';
    el.disabled = !slot.available;
    el.className = slot.available ? 'slot' : 'slot unavailable';
    const time = document.createElement('span');
    time.textContent = slot.start;
    const detail = document.createElement('small');
    detail.textContent = slot.available ? `${slot.durationMinutes} min` :
      (slot.reason === 'reserved' ? 'Reservado' : 'Indisponível');
    el.append(time, detail);
    if (slot.available) {
      el.setAttribute('aria-pressed', 'false');
      el.addEventListener('click', () => {
        if (button.disabled) return;
        const prior = slotsEl.querySelector('.selected');
        prior?.classList.remove('selected');
        prior?.setAttribute('aria-pressed', 'false');
        el.classList.add('selected');
        el.setAttribute('aria-pressed', 'true');
        selectedSlot = slot;
        form.hidden = false;
        message.textContent = '';
        form.scrollIntoView({ block: 'nearest' });
      });
    }
    return el;
  }

  async function loadSlots() {
    query?.abort();
    selectedSlot = null;
    form.hidden = true;
    if (!propertyId || !dateInput.value) return hint('Selecione uma data para consultar os horários.');
    if (!dateInput.validity.valid) return hint('Escolha uma data entre hoje e os próximos 14 dias.');
    hint('Consultando horários...');
    const request = new AbortController();
    query = request;
    try {
      const params = new URLSearchParams({ date: dateInput.value, propertyId, ref });
      if (rescheduleToken) params.set('excludeToken', rescheduleToken);
      const response = await fetch(`/api/availability?${params}`, { signal: request.signal });
      const data = await response.json();
      if (request.signal.aborted) return;
      if (!response.ok) throw new Error(data.error || 'Não foi possível consultar os horários.');
      if (!data.slots.length) return hint('Sem horários nesta data. Escolha outro dia útil.');
      slotsEl.replaceChildren(...data.slots.map(slotButton));
    } catch (error) {
      if (!request.signal.aborted) hint(error.message);
    }
  }

  function selectCard(card) {
    if (button.disabled) return;
    for (const item of cards) {
      item.classList.toggle('selected', item === card);
      item.setAttribute('aria-pressed', String(item === card));
    }
    propertyId = card.dataset.propertyId;
    const code = document.createElement('strong');
    code.textContent = `Cód. ${card.dataset.propertyCode}`;
    selectedText.replaceChildren(code, document.createElement('br'), card.dataset.propertyTitle);
    dateInput.disabled = false;
    message.textContent = '';
    loadSlots();
  }

  for (const card of cards) {
    card.addEventListener('click', () => {
      selectCard(card);
      if (window.matchMedia('(max-width: 980px)').matches) {
        document.querySelector('#bookingPanel').scrollIntoView({ block: 'start' });
      }
    });
    if (selectedCode && card.dataset.propertyCode === selectedCode) selectCard(card);
  }

  dateInput.addEventListener('input', () => {
    message.textContent = '';
    loadSlots();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!propertyId || !selectedSlot || !dateInput.value || !dateInput.validity.valid || button.disabled) return;
    const body = { date: dateInput.value, startTime: selectedSlot.start };
    if (!rescheduleToken) {
      const clientName = document.querySelector('#clientName').value.trim();
      if (!clientName) {
        message.textContent = 'Informe seu nome.';
        return;
      }
      Object.assign(body, {
        propertyId: Number(propertyId), ref, clientName,
        clientPhone: document.querySelector('#clientPhone').value,
        clientEmail: document.querySelector('#clientEmail').value,
        notes: document.querySelector('#notes').value
      });
    }
    button.disabled = true;
    dateInput.disabled = true;
    button.textContent = 'Enviando...';
    message.textContent = '';
    try {
      const endpoint = rescheduleToken ? `/api/appointments/${encodeURIComponent(rescheduleToken)}/reschedule` : '/api/appointments';
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Não foi possível salvar o horário.');
      window.location.assign(data.redirect);
    } catch (error) {
      button.disabled = false;
      dateInput.disabled = false;
      button.textContent = buttonLabel;
      message.textContent = error.message;
      await loadSlots();
      message.scrollIntoView({ block: 'nearest' });
    }
  });
})();
