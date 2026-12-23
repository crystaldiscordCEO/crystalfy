"use strict";

(() => {
  if (!Crystal.phone.safari || navigator.standalone) return;

  const SHARE = '<svg viewBox="0 0 24 24"><path d="M12 2.6 7.6 7 9 8.4l2-2V15h2V6.4l2 2L16.4 7zM5 10h3v2H7v8h10v-8h-1v-2h3v12H5z"/></svg>';
  const DOTS = '<svg viewBox="0 0 24 24"><path d="M5 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm7 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm7 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4z"/></svg>';
  const PLUS = '<svg viewBox="0 0 24 24"><path d="M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm1 2v14h14V5zm6 3h2v3h3v2h-3v3h-2v-3H8v-2h3z"/></svg>';
  const CHECK = '<svg viewBox="0 0 24 24"><path d="m9.5 16.2-4.2-4.2-1.5 1.4 5.7 5.8L20.6 8l-1.4-1.4z"/></svg>';

  const sheet = document.createElement("div");
  sheet.className = "modal home-screen";
  sheet.innerHTML = `<div class="modal-card glass" role="dialog" aria-modal="true" aria-label="Crystalfy на экран «Домой»">
    <img src="assets/icon-180.png" alt="">
    <h2>Поставь Crystalfy на экран «Домой»</h2>
    <div class="sub">Будет открываться как обычное приложение. Файл и компьютер не нужны</div>
    <ol>
      <li><i>${SHARE}</i><span>Нажми «Поделиться» внизу экрана или в <b>меню ${DOTS}</b></span></li>
      <li><i>${PLUS}</i><span>Выбери «На экран „Домой“»</span></li>
      <li><i>${CHECK}</i><span>Нажми «Добавить» и открой Crystalfy с экрана</span></li>
    </ol>
    <button class="btn ghost">Слушать здесь</button>
  </div>`;
  sheet.querySelector("button").addEventListener("click", () => sheet.remove());
  document.body.append(sheet);
})();
