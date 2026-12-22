# Как написать плагин для Crystalfy

Плагин это один файл `имя.plugin.js`, который вызывает `Crystal.plugin({...})`. Чтобы установить, перетащи файл в окно плеера или нажми «Установить из файла» на странице плагинов.

```js
Crystal.plugin({
  id: "hello",
  name: "Привет",
  icon: "✨",
  description: "Что делает плагин",
  author: "Ты",
  tags: ["Удобство"],
  start(api) {
    api.on("trackchange", track => api.ui.toast("Играет: " + track.title));
  }
});
```

Все, что плагин добавил через `api`, само убирается, когда его выключают. Писать `stop` не обязательно.

## События: `api.on(name, fn)`

| Событие | Когда | Что приходит |
|---|---|---|
| `trackchange` | сменился трек | трек |
| `play`, `pause` | старт и пауза | |
| `time` | несколько раз в секунду | текущее время в секундах |
| `ended` | трек доиграл | трек |
| `beforeplay` | перед стартом | `{ prevent() }`, чтобы отменить запуск |
| `frame` | каждый кадр, пока играет музыка | плавное время в секундах |
| `shuffled` | очередь перемешали | |
| `like` | лайк | `{ track, liked }` |
| `wavepointer` | клик по волне | `{ event, prevent() }` |
| `accent` | сменился акцентный цвет | цвет |
| `setting` | сменилась настройка | `{ key, value }` |

## Плеер: `api.player`

`play()`, `pause()`, `toggle()`, `next()`, `prev()`, `seek(sec)`, `current()`, `playList(tracks, index)`

Также доступны `api.audio` (сам HTMLAudioElement) и `api.state` (треки, очередь, тема).

## Интерфейс: `api.ui`

| Метод | Что делает |
|---|---|
| `toast(text)` | всплывающее уведомление |
| `addPlayerButton({ icon, title, onClick })` | кнопка в плеере справа |
| `addPage({ id, title, icon, render(el) })` | своя страница в боковом меню |
| `addTab({ id, title, render(el) })` | вкладка в правой панели |
| `addCommand({ title, hint, run })` | команда в палитре Ctrl+K |
| `addPlaylist({ id, name, color, tracks() })` | свой плейлист |
| `popover(anchor, items, title)` | всплывающее меню, `items: [{ label, hint, active, run }]` |
| `css(text)` | добавить свои стили |
| `element(html, parent)` | вставить элемент |

## Звук: `api.audioGraph`

```js
api.audioGraph.ready(ctx => {
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 800;
  api.audioGraph.addFilter(filter, filter, 50);
});
```

Третий аргумент это порядок в цепочке: эквалайзер стоит на 10, эффекты скорости на 20, мягкая пауза на 100.

## Остальное

- `api.storage.get(key, default)` и `api.storage.set(key, value)` сохраняют данные плагина
- `api.storage.watch(key, fn)` сообщает, что эти данные пришли из облака или из копии
- `api.interval(fn, ms)` и `api.timeout(fn, ms)` таймеры, которые сами очищаются
- `api.onDispose(fn)` выполнится при выключении плагина
- `settings(el, api)` в описании плагина рисует настройки в его карточке

## Безопасность

Плагин работает с полным доступом к плееру. Ставь только те плагины, которым доверяешь.
