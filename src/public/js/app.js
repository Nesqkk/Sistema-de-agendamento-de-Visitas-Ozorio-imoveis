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
  let selectedProperty = null;
  let selectedSlot = null;

  function isoToday() {
    const now = new Date();
    const offset = now.getTimezoneOffset();
    return new Date(now.getTime() - offset * 60000).toISOString().slice(0, 10);
  }

  async function loadSlots() {
    selectedSlot = null;
    form.hidden = true;
    if (!selectedProperty || !dateInput.value) return;
    slotsEl.innerHTML = '<span class="muted">Consultando horários...</span>';
    try {
      const params = new URLSearchParams({ date: dateInput.value, propertyId: selectedProperty.id, ref });
      if (rescheduleToken) params.set('excludeToken', rescheduleToken);
      const response = await fetch(`/api/availability?${params}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Não foi possível consultar horários.');
      if (!data.slots.length) {
        slotsEl.innerHTML = '<span class="muted">Não há horários livres nesta data.</span>';
        return;
      }
      slotsEl.innerHTML = '';
      data.slots.forEach((slot) => {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'slot';
        el.innerHTML = `${slot.start}<small>${slot.durationMinutes} min</small>`;
        el.addEventListener('click', () => {
          document.querySelectorAll('.slot').forEach((item) => item.classList.remove('selected'));
          el.classList.add('selected');
          selectedSlot = slot;
          form.hidden = false;
          message.textContent = '';
        });
        slotsEl.appendChild(el);
      });
    } catch (error) {
      slotsEl.innerHTML = `<span class="muted">${error.message}</span>`;
    }
  }

  function selectCard(card) {
    if (rescheduleToken && selectedCode && card.dataset.propertyCode !== selectedCode) return;
    cards.forEach((item) => item.classList.remove('selected'));
    card.classList.add('selected');
    selectedProperty = {
      id: card.dataset.propertyId,
      code: card.dataset.propertyCode,
      title: card.dataset.propertyTitle
    };
    selectedText.innerHTML = `<strong>Cód. ${selectedProperty.code}</strong><br>${selectedProperty.title}`;
    dateInput.disabled = false;
    dateInput.min = isoToday();
    if (dateInput.value) loadSlots();
  }

  cards.forEach((card) => {
    if (rescheduleToken && selectedCode && card.dataset.propertyCode !== selectedCode) {
      card.disabled = true;
      card.classList.add('unavailable-for-reschedule');
    }
    card.addEventListener('click', () => selectCard(card));
    if (selectedCode && card.dataset.propertyCode === selectedCode) selectCard(card);
  });

  dateInput?.addEventListener('change', loadSlots);

  button?.addEventListener('click', async () => {
    if (!selectedProperty || !selectedSlot) return;
    const clientName = document.querySelector('#clientName').value.trim();
    if (!clientName) {
      message.textContent = 'Informe seu nome.';
      return;
    }
    button.disabled = true;
    button.textContent = 'Confirmando...';
    message.textContent = '';
    try {
      const endpoint = rescheduleToken ? `/api/appointments/${encodeURIComponent(rescheduleToken)}/reschedule` : '/api/appointments';
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          propertyId: Number(selectedProperty.id), ref, clientName,
          clientPhone: document.querySelector('#clientPhone').value,
          clientEmail: document.querySelector('#clientEmail').value,
          notes: document.querySelector('#notes').value,
          date: dateInput.value, startTime: selectedSlot.start
        })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Não foi possível confirmar.');
      window.location.assign(data.redirect);
    } catch (error) {
      message.textContent = error.message;
      button.disabled = false;
      button.textContent = 'Confirmar visita';
      loadSlots();
    }
  });
})();
