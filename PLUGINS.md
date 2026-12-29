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
| `frame` | около 30 раз в секунду, пока играет музыка и окно активно | плавное время в секундах |
| `seen` | окно стало активным или ушло в фон | `true`, если активно |
| `shuffled` | очередь перемешали | |
| `words` | нашелся, сменился или сдвинулся текст песни | трек |
| `like` | лайк | `{ track, liked }` |
| `wavepointer` | клик по волне | `{ event, prevent() }` |
| `accent` | сменился акцентный цвет | цвет |
| `setting` | сменилась настройка | `{ key, value }` |

Если плагин рисует сам через `requestAnimationFrame`, рисуй только когда `Crystal.pace.due(now)` вернул `true`, и останавливайся, пока `Crystal.pace.away()`. Тогда все эффекты попадают в один кадр, и видеокарта почти не занята.

## Плеер: `api.player`

`play()`, `pause()`, `toggle()`, `next()`, `prev()`, `seek(sec)`, `current()`, `playList(tracks, index)`

Также доступны `api.audio` (сам HTMLAudioElement) и `api.state` (треки, очередь, тема).

## Интерфейс: `api.ui`

| Метод | Что делает |
|---|---|
| `toast(text)` | всплывающее уведомление |
| `addPlayerButton({ icon, title, name, pinned, onClick })` | кнопка в меню «Инструменты» справа в плеере. `name` это короткая подпись в меню, с `pinned: true` кнопка видна в плеере всегда |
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

Так фильтр попадает на песни, которые плеер играет сам: на Audius и на твои файлы. Песни из SoundCloud играют в своем виджете, туда доходят только полосы, их ставит `api.audioGraph.tone([{ type, frequency, Q, gain }])`. Это место одно, и его занимает эквалайзер. `api.player.deaf()` отвечает, что до песни, которая играет сейчас, полосы не достают.

## Остальное

- `api.storage.get(key, default)` и `api.storage.set(key, value)` сохраняют данные плагина
- `api.storage.watch(key, fn)` сообщает, что эти данные пришли из облака или из копии
- `api.interval(fn, ms)` и `api.timeout(fn, ms)` таймеры, которые сами очищаются
- `api.onDispose(fn)` выполнится при выключении плагина
- `whole: true` в описании плагина говорит, что он умеет находить полные версии песен. Такой плагин работает и выключенным, пока на странице плагинов включены «Полные версии песен»: `api.quiet` тогда равен `true`, а вкладка из `api.addSearchProvider` в поиске не появляется
- `settings(el, api)` в описании плагина рисует настройки в его карточке

## Безопасность

Плагин работает с полным доступом к плееру. Ставь только те плагины, которым доверяешь.
