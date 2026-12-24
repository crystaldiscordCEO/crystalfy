"use strict";

const say = (() => {
  const NEAR = /^(ru|uk|be|kk|ky|uz|tg|tk|tt|az|hy|ka)\b/i;
  const ENGLISH = {
    "Свернуть": "Minimize",
    "Закрыть": "Close",
    "Вся музыка.": "All your music.",
    "Один кристалл.": "One crystal.",
    "Лёгкий плеер для SoundCloud, YouTube, Audius и твоих файлов. Темы, плагины и тексты, которые подсвечиваются под музыку.": "A light player for SoundCloud, YouTube, Audius and your files. Themes, plugins and lyrics that light up with the music.",
    "Установить": "Install",
    "Параметры": "Options",
    "Скрыть": "Hide",
    "Изменить": "Change",
    "Ярлык на рабочем столе": "Desktop shortcut",
    "Ярлык в меню Пуск": "Start menu shortcut",
    "Удаление": "Uninstall",
    "Уже уходишь?": "Leaving already?",
    "Crystalfy удалится вместе с ярлыками. Плейлисты и настройки можно оставить на случай, если вернёшься.": "Crystalfy and its shortcuts will be removed. You can keep your playlists and settings in case you come back.",
    "Удалить мои плейлисты и настройки": "Delete my playlists and settings",
    "Удалить": "Uninstall",
    "Оставить": "Keep",
    "Готовим место": "Making room",
    "Crystalfy готов": "Crystalfy is ready",
    "Всё на месте. Включай любимый трек.": "Everything is in place. Play your favorite track.",
    "Запустить": "Open",
    "Что-то пошло не так": "Something went wrong",
    "Не получилось": "It did not work",
    "Попробовать ещё раз": "Try again",
    "Crystalfy удалён": "Crystalfy is removed",
    "Спасибо, что слушал с нами. Возвращайся в любой момент.": "Thank you for listening with us. Come back any time.",
    "МБ": "MB",
    "Без рекламы": "No ads",
    "Без трекеров": "No trackers",
    "Переустановить": "Reinstall",
    "Обновить": "Update",
    "Найдена версия": "Version",
    ". Обновим плеер, а твои плейлисты, темы и настройки останутся на месте.": " is installed. The player will be updated, and your playlists, themes and settings will stay.",
    "Установщик собран без приложения": "The installer was built without the app",
    "Не получилось заменить Crystalfy.exe, закрой плеер и попробуй ещё раз": "Could not replace Crystalfy.exe, close the player and try again",
    "Нет доступа к папке": "No access to the folder",
    "Распаковываем Crystalfy": "Unpacking Crystalfy",
    "Создаём ярлыки": "Creating shortcuts",
    "Регистрируем в Windows": "Registering in Windows",
    "Готово": "Done",
    "Crystalfy не найден": "Crystalfy was not found",
    "Закрываем Crystalfy": "Closing Crystalfy",
    "Убираем ярлыки": "Removing shortcuts",
    "Удаляем файлы": "Deleting files",
    "Чистим реестр": "Cleaning the registry"
  };
  if (NEAR.test(navigator.language)) return text => text;

  const parts = Object.keys(ENGLISH).sort((a, b) => b.length - a.length);
  const speak = text => parts.reduce((line, part) => line.replaceAll(part, ENGLISH[part]), text);
  document.documentElement.lang = "en";
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) walk.currentNode.data = speak(walk.currentNode.data);
  document.body.querySelectorAll("[title]").forEach(el => { el.title = speak(el.title); });
  return speak;
})();
