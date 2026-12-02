/* Driver Pulse: voluntary, device-only check-in. No dispatcher telemetry. */
(() => {
  'use strict';
  const root = document.querySelector('[data-driver-pulse]');
  if (!root) return;
  const choices = [
    ['focused','Focused and ready'],
    ['energized','Energized'],
    ['tired','Feeling tired'],
    ['stressed','Feeling stressed']
  ];
  const title = document.createElement('h2');
  title.textContent = 'Driver Pulse';
  const intro = document.createElement('p');
  intro.textContent = 'Optional check-in. Your answer stays on this screen and is not sent to dispatch.';
  const form = document.createElement('form');
  const label = document.createElement('label');
  label.textContent = 'How are you feeling before this trip? ';
  const select = document.createElement('select');
  select.required = true;
  const placeholder = new Option('Choose your current state', '', true, true);
  placeholder.disabled = true;
  select.add(placeholder);
  choices.forEach(([value, text]) => select.add(new Option(text, value)));
  label.append(select);
  const button = document.createElement('button');
  button.type = 'submit';
  button.textContent = 'Get my recommendation';
  const result = document.createElement('p');
  result.setAttribute('role', 'status');
  form.append(label, button);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const advice = {
      focused: 'Keep your scheduled breaks and hours-of-service limits. Stay alert for changes in your condition.',
      energized: 'Feeling energized does not extend legal driving hours. Follow your planned breaks and rest requirements.',
      tired: 'Consider stopping in a safe location for rest before continuing. Do not drive when fatigued.',
      stressed: 'Consider a safe break and reassess your focus before driving. Do not continue if you cannot drive safely.'
    };
    result.textContent = advice[select.value] || '';
  });
  root.replaceChildren(title, intro, form, result);
})();
