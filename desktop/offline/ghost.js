// The card of a dragged tab: the app puts what it says into window.card (src/tabs.rs).
window.showCard = () => {
  const c = window.card;
  if (!c) return;
  const el = document.querySelector('.card');
  el.hidden = false;
  el.classList.toggle('light', c.light);
  el.querySelector('svg').innerHTML = c.icon;
  el.querySelector('b').textContent = c.title;
  el.querySelector('.n').textContent = c.note;
};
window.showCard();
