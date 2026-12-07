// Interface language. The UI is written in English; Russian is applied by a small DOM translator:
// it swaps text nodes and a few attributes, remembers the original, and restores it when the language goes back.
// Names the user typed (layers, clips, projects) are never touched.
import { useSyncExternalStore } from 'react'
import { RU_EXTRA } from './i18nExtra'

export type Lang = 'en' | 'ru'
const KEY = 'amphibrach.lang'

const initial = (): Lang => {
  const saved = localStorage.getItem(KEY)
  if (saved === 'ru' || saved === 'en') return saved
  return navigator.language.toLowerCase().startsWith('ru') ? 'ru' : 'en'
}

let lang: Lang = initial()
const listeners = new Set<() => void>()
export const getLang = (): Lang => lang
export function setLang(next: Lang): void {
  if (next === lang) return
  lang = next
  localStorage.setItem(KEY, next)
  document.documentElement.lang = next
  if (started) sweep(document.body)
  listeners.forEach((f) => f())
}
export const useLang = (): Lang => useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f) } }, getLang)

const plural = (n: number, one: string, few: string, many: string): string => {
  const a = Math.abs(n) % 100, b = a % 10
  if (a > 10 && a < 20) return many
  if (b > 1 && b < 5) return few
  if (b === 1) return one
  return many
}

const RU: Record<string, string> = {
  ...RU_EXTRA,
  // Welcome
  'Welcome': 'Добро пожаловать',
  'Thank you for trying Amphibrach': 'Спасибо, что попробовали Amphibrach',
  'It means a lot that you are here. Amphibrach is still in testing: some things are unfinished, some will change, and you may run into bugs.': 'Очень ценно, что вы с нами. Amphibrach ещё в тестировании: что-то не доделано, что-то изменится, и вы можете встретить ошибки.',
  'Projects are saved on their own, but keep a copy of anything important. If something gets in your way, tell us. That is exactly what this test is for.': 'Проекты сохраняются сами, но копию важного лучше хранить отдельно. Если что-то мешает, расскажите нам. Именно для этого и нужен тест.',
  'Don’t show again': 'Больше не показывать',
  'Get started': 'Начать',
  'Language': 'Язык',
  // Home
  'Vertical': 'Вертикальные', 'Wide': 'Широкие', 'Square': 'Квадратные', 'All': 'Все',
  'TikTok, Reels, Shorts': 'TikTok, Reels, Shorts',
  'Feed posts': 'Посты в ленту', 'Portrait': 'Портрет', 'Ultra HD video': 'Видео Ultra HD',
  'Search projects': 'Поиск проектов',
  'Amphibrach / Projects': 'Amphibrach / Проекты',
  'Projects': 'Проекты', 'Starred': 'Избранное', 'Format': 'Формат', 'Sort': 'Сортировка', 'Last edited': 'По изменению',
  'View': 'Вид', 'Grid': 'Сетка', 'List': 'Список',
  'No starred projects': 'Нет избранных проектов', 'Star a project to keep it here': 'Отметьте проект звездой, чтобы он был здесь',
  'Star': 'В избранное', 'Remove star': 'Убрать из избранного',
  'Open file…': 'Открыть файл…', 'Back to editor': 'Назад в редактор', 'Esc': 'Esc', 'Stored in': 'Хранятся в',
  'Loading…': 'Загрузка…', 'Choose a format': 'Выберите формат', 'Name': 'Название', 'Length': 'Длина', 'Edited': 'Изменён',
  'No projects yet': 'Проектов пока нет', 'Pick a format with New project to begin': 'Нажмите «Новый проект» и выберите формат',
  'Blank canvas': 'Пустой холст', 'Frames of any size, added later': 'Кадры любого размера, добавите позже',
  'Open': 'Открыть', 'Rename': 'Переименовать', 'Duplicate': 'Дублировать', 'New project': 'Новый проект',
  'Show in folder': 'Показать в папке', 'Delete': 'Удалить', 'Move to recycle bin': 'В корзину', 'open now': 'открыт сейчас',
  // LeftBar
  'Stickers': 'Стикеры', 'Collapse': 'Свернуть', 'Expand': 'Развернуть', 'All projects': 'Все проекты',
  'All projects (Ctrl+Shift+H)': 'Все проекты (Ctrl+Shift+H)',
  'Ctrl+S saves the project to a file': 'Ctrl+S сохраняет проект в файл',
  'Not saved to a file': 'Не сохранён в файл', 'Search files': 'Поиск файлов', 'Library': 'Библиотека',
  'Resolution': 'Разрешение', 'Duration': 'Длительность', 'Size': 'Размер', 'Type': 'Тип', 'Status': 'Статус',
  'File not found': 'Файл не найден', 'Not saved': 'Не сохранён', 'Files': 'Файлы', 'Layers': 'Слои',
  'No layers yet': 'Слоёв пока нет', 'Drop video, audio or images here, or press +': 'Перетащите сюда видео, звук или картинки или нажмите +',
  'Double-click to rename': 'Двойной щелчок, чтобы переименовать', 'Project menu': 'Меню проекта', 'Project': 'Проект',
  'Show': 'Показать', 'Hide': 'Скрыть', 'Lock': 'Заблокировать', 'Unlock': 'Разблокировать',
  'Pause': 'Пауза', 'Play': 'Играть',
  // Canvas
  'Pause  Space': 'Пауза  Space', 'Play  Space': 'Играть  Space', 'Resolve': 'Решить',
  'Enter to post · Esc to cancel': 'Enter — отправить · Esc — отмена', 'Empty canvas': 'Холст пуст', 'Draw a frame with': 'Нарисуйте кадр клавишей',
  // App menus
  'Copy': 'Копировать', 'Cut': 'Вырезать', 'Paste': 'Вставить', 'Paste here': 'Вставить сюда', 'Redo': 'Повторить', 'Undo': 'Отменить',
  'Remove auto layout': 'Убрать автолейаут', 'Add auto layout': 'Добавить автолейаут', 'Release mask': 'Освободить маску', 'Use as mask': 'Использовать как маску',
  'Ripple delete': 'Удалить со сдвигом', 'Del': 'Del', 'New frame 16:9': 'Новый кадр 16:9', 'New frame 9:16': 'Новый кадр 9:16',
  'New 16:9 video': 'Новое видео 16:9', 'New 9:16 video': 'Новое видео 9:16', 'Zoom to fit': 'Масштаб по размеру', 'Zoom to 100%': 'Масштаб 100%',
  'Save': 'Сохранить', 'Save as…': 'Сохранить как…', 'Hide flicker log': 'Скрыть журнал морганий', 'Flicker log': 'Журнал морганий',
  'Export failed': 'Не удалось экспортировать', 'Voice': 'Голос', 'Voice recorded': 'Голос записан',
  'The app restarted after a crash. Your project was restored': 'Приложение перезапустилось после сбоя. Проект восстановлен',
  'Put the shape over the layer it should cut, or select both': 'Поставьте фигуру поверх слоя, который нужно вырезать, или выделите оба',
  'Move': 'Перемещение', 'Ellipse': 'Эллипс', 'Frame': 'Кадр', 'Text': 'Текст', 'Vector': 'Вектор',
  // ColorPicker
  'Solid': 'Цвет', 'Radial': 'Радиальный', 'Linear': 'Линейный', 'Image': 'Картинка', 'Fill': 'Заливка', 'Click to add a stop': 'Нажмите, чтобы добавить точку',
  'Color': 'Цвет', 'Opacity': 'Прозрачность', 'Import image': 'Импорт картинки', 'Image fit': 'Вписывание', 'Fit': 'Вписать', 'Tile': 'Мозаика',
  'Hue': 'Оттенок', 'Stops': 'Точки', 'No images in the project yet: import one': 'В проекте нет картинок: импортируйте',
  'On this page': 'На этой странице', 'Edit fill': 'Править заливку',
  // Curve
  'Motion curve': 'Кривая движения', 'Add a key after this one to see the curve': 'Добавьте ключ после этого, чтобы увидеть кривую', 'Speed curve': 'Кривая скорости',
  // Errors, dialogs
  'Something went wrong': 'Что-то пошло не так', 'Your project is saved. Reload to continue where you left off': 'Проект сохранён. Перезагрузите, чтобы продолжить с того же места',
  'Reload': 'Перезагрузить', 'Export video': 'Экспорт видео', 'Video exported': 'Видео экспортировано', 'Progress': 'Прогресс', 'Cancel': 'Отмена',
  'Clear': 'Очистить', 'Close': 'Закрыть', 'Remounts': 'Перемонтирования', 'Blinks': 'Моргания', 'Reloads': 'Перезагрузки', 'Stalls': 'Зависания', 'Copied': 'Скопировано',
  'Nothing yet. Work as usual; blinks show up here': 'Пока пусто. Работайте как обычно: моргания появятся здесь',
  'Autosaved versions': 'Автосохранённые версии', 'No versions yet': 'Версий пока нет', 'Open version': 'Открыть версию',
  'MP4 · H.264': 'MP4 · H.264', 'Plays everywhere': 'Играет везде', 'MP4 · H.265': 'MP4 · H.265', 'Half the size of H.264, slower to make': 'Вдвое меньше H.264, дольше делается', 'MP4 · AV1': 'MP4 · AV1',
  // RightBar
  'Typewriter': 'Печатная машинка', 'Word pop': 'Слова по одному', 'Letters rise': 'Буквы вверх', 'Free': 'Свободно', 'Box': 'Блок', 'Shadow': 'Тень', 'Label': 'Подпись',
  'Left': 'Слева', 'Right': 'Справа', 'Top': 'Сверху', 'Bottom': 'Снизу', 'FPS': 'FPS', 'Quality': 'Качество', 'High': 'Высокое', 'Medium': 'Среднее', 'Low': 'Низкое',
  'Select a frame with video': 'Выберите кадр с видео', 'Select layers to export': 'Выберите слои для экспорта', 'Export': 'Экспорт',
  'Auto layout': 'Автолейаут', 'Remove auto layout  Alt+Shift+A': 'Убрать автолейаут  Alt+Shift+A', 'Add auto layout  Shift+A': 'Добавить автолейаут  Shift+A',
  'Hug width': 'По ширине содержимого', 'Hug height': 'По высоте содержимого', 'Fill width': 'На всю ширину', 'Fill height': 'На всю высоту',
  'Takes the free space of the auto layout frame': 'Занимает свободное место автолейаута', 'Stretches across the auto layout frame': 'Растягивается по автолейауту',
  'Mixed': 'Разное', 'Vertical: how the layer follows its frame\'s height': 'Вертикаль: как слой следует высоте кадра',
  'Color style: shared by every layer that uses it': 'Стиль цвета: общий для всех слоёв, которые его используют',
  'No style': 'Без стиля', 'Create style from this fill': 'Создать стиль из заливки', 'Create style from this text': 'Создать стиль из текста', 'Detach style': 'Отвязать стиль',
  'Local styles': 'Локальные стили', 'Delete style: layers keep how they look': 'Удалить стиль: слои сохранят вид',
  'Flip vertical  Shift+V': 'Отразить по вертикали  Shift+V', 'Flip horizontal  Shift+H': 'Отразить по горизонтали  Shift+H', 'More': 'Ещё', 'Scale': 'Масштаб',
  'Auto width': 'Авто-ширина', 'The box grows with the text': 'Блок растёт вместе с текстом', 'Show or hide': 'Показать или скрыть', 'Time': 'Время',
  'Crop': 'Обрезка', 'Reset crop': 'Сбросить обрезку', 'Crop to a shape': 'Обрезать по фигуре', 'Custom': 'Своя',
  'Chroma key': 'Хромакей', 'Remove chroma key': 'Убрать хромакей', 'Add chroma key': 'Добавить хромакей', 'Spill: takes the key color off edges': 'Spill: убирает цвет ключа с краёв',
  'Playback': 'Воспроизведение', 'Blur fill': 'Размытая подложка', 'Blur': 'Размытие', 'Play backwards': 'Играть назад', 'Smooth out camera shake': 'Сгладить тряску камеры',
  'Mask': 'Маска', 'Release mask (Ctrl+Alt+M)': 'Освободить маску (Ctrl+Alt+M)', 'Typography': 'Типографика', 'Add fill': 'Добавить заливку', 'Add stroke': 'Добавить обводку',
  'Width': 'Ширина', 'Adjust': 'Коррекция', 'Exposure': 'Экспозиция', 'Temperature': 'Температура', 'Filter': 'Фильтр', 'Color filter': 'Цветной фильтр', 'No filter': 'Без фильтра',
  'Effects': 'Эффекты', 'Add drop shadow': 'Добавить тень', 'Layer blur': 'Размытие слоя', 'Show for part of the video': 'Показывать часть видео', 'Start': 'Начало', 'Out': 'Конец',
  'Speed follows the curve below': 'Скорость следует кривой ниже', 'Speed': 'Скорость', 'Fade out': 'Затухание', 'Audio': 'Звук', 'Volume': 'Громкость',
  'Remove the beat marks': 'Убрать метки ритма', 'Clear beats': 'Очистить ритм', 'Remove the volume keys': 'Убрать ключи громкости', 'Clear volume keys': 'Очистить ключи громкости',
  'Partial': 'Частично', 'Copies of it are instances and follow its changes': 'Копии — экземпляры и повторяют его изменения', 'Changed here:': 'Изменено здесь:',
  'Fit to clips': 'По клипам', 'Reverse': 'Реверс', 'Stabilize': 'Стабилизировать', 'Freeze': 'Заморозить', 'Apply to all captions': 'Применить ко всем титрам',
  'Select one layer to edit its fill': 'Выберите один слой, чтобы править заливку', 'Drop shadow': 'Тень', 'Curve': 'Кривая', 'Reduce noise': 'Убрать шум', 'Even out loudness': 'Выровнять громкость',
  'Remove': 'Убрать', 'Style name': 'Название стиля',
  // Timeline
  'Dissolve': 'Растворение', 'Through black': 'Через чёрное', 'Zoom': 'Увеличение', 'Push left': 'Сдвиг влево', 'Push right': 'Сдвиг вправо', 'Push up': 'Сдвиг вверх', 'Wipe': 'Шторка', 'Circle': 'Круг',
  'No room here': 'Здесь нет места', 'Drag to move the playhead': 'Тяните, чтобы двигать маркер', 'Show track': 'Показать дорожку', 'Hide track': 'Скрыть дорожку', 'Done': 'Готово',
  'Drag video, sound or pictures from Files onto this frame': 'Перетащите видео, звук или картинки из «Файлов» на этот кадр', 'Transition': 'Переход',
  // library / model
  'Title': 'Заголовок', 'Your title': 'Ваш заголовок', 'Subtitle': 'Подзаголовок', 'Lower third': 'Нижняя плашка', 'NEW': 'НОВОЕ', 'Arrow': 'Стрелка', 'Burst': 'Вспышка', 'Heart': 'Сердце',
  'Speech bubble': 'Облачко', 'Circle highlight': 'Круг-выделение', 'Cross': 'Крест', 'Whoosh': 'Вжух', 'Pop': 'Хлопок', 'Click': 'Клик', 'Hero': 'Герой', 'Bullet': 'Пункт',
  'Jump cut': 'Склейка', 'Flash out': 'Вспышка', 'Vivid': 'Яркий'
}

// Strings with numbers or names inside
const PATTERNS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^(\d+) frames?$/, (m) => `${m[1]} ${plural(+m[1], 'кадр', 'кадра', 'кадров')}`],
  [/^(\d+) layers?$/, (m) => `${m[1]} ${plural(+m[1], 'слой', 'слоя', 'слоёв')}`],
  [/^(\d+) clips?$/, (m) => `${m[1]} ${plural(+m[1], 'клип', 'клипа', 'клипов')}`],
  [/^(\d+) projects?$/, (m) => `${m[1]} ${plural(+m[1], 'проект', 'проекта', 'проектов')}`],
  [/^Edited (.+)$/, (m) => `Изменён ${tr(m[1])}`],
  [/^(\d+) min ago$/, (m) => `${m[1]} мин назад`],
  [/^(\d+) h ago$/, (m) => `${m[1]} ч назад`],
  [/^(\d+) d ago$/, (m) => `${m[1]} дн. назад`],
  [/^Freeze frame: a (\d+) second still at the playhead$/, (m) => `Стоп-кадр: ${m[1]} с неподвижной картинки на маркере`],
  [/^Export (.+)$/, (m) => `Экспорт ${m[1]}`],
  [/^Video (\d+)$/, (m) => `Видео ${m[1]}`],
  [/^Overlay (\d+)$/, (m) => `Наложение ${m[1]}`],
  [/^Audio (\d+)$/, (m) => `Звук ${m[1]}`],
  [/^Crop (.+)$/, (m) => `Обрезка: ${RU[m[1]] ?? m[1]}`],
  [/^Open "(.+)"$/, (m) => `Открыть «${m[1]}»`],
  [/^Delete "(.+)"\?$/, (m) => `Удалить «${m[1]}»?`]
]

// Elements whose text is the user's own, never translated
const SKIP = '.tl-name, .tl-clip-name, .home-row-name, .project-name, .rename, .node, .layer-name, .clip-name, .file-name, [contenteditable], input, textarea, script, style, [data-notr]'
const ATTRS = ['title', 'data-tip', 'placeholder', 'aria-label'] as const

function tr(src: string): string {
  const m = /^(\s*(?:·\s+)?)([\s\S]*?)(\s*)$/.exec(src)!
  const core = m[2]
  if (!core) return src
  let out = RU[core]
  if (out === undefined) {
    for (const [re, f] of PATTERNS) { const r = re.exec(core); if (r) { out = f(r); break } }
  }
  if (out === undefined && core.includes('  ')) { // "Label  Shortcut"
    const [a, ...rest] = core.split('  ')
    if (RU[a]) out = `${RU[a]}  ${rest.join('  ')}`
  }
  if (out === undefined && core.includes(' · ')) { // pieces joined with a dot
    const parts = core.split(' · ')
    const t = parts.map((p) => tr(p))
    if (t.some((p, i) => p !== parts[i])) out = t.join(' · ')
  }
  return out === undefined ? src : m[1] + out + m[3]
}

const textRec = new WeakMap<Text, { orig: string; shown: string }>()
const attrRec = new WeakMap<Element, Map<string, { orig: string; shown: string }>>()
let started = false

function doText(n: Text): void {
  const rec = textRec.get(n)
  if (rec && n.data === rec.shown) { // untouched since we wrote it: follow the language
    const next = lang === 'ru' ? tr(rec.orig) : rec.orig
    if (next !== n.data) { rec.shown = next; n.data = next }
    return
  }
  const el = n.parentElement
  if (!el || el.closest(SKIP)) return
  if (lang !== 'ru') { if (rec) textRec.delete(n); return }
  const shown = tr(n.data)
  if (shown === n.data) { if (rec) textRec.delete(n); return }
  textRec.set(n, { orig: n.data, shown })
  n.data = shown
}

function doAttrs(el: Element): void {
  if (el.closest('[data-notr]')) return
  let m = attrRec.get(el)
  for (const a of ATTRS) {
    const cur = el.getAttribute(a)
    if (cur === null) { m?.delete(a); continue }
    const rec = m?.get(a)
    if (rec && cur === rec.shown) {
      const next = lang === 'ru' ? tr(rec.orig) : rec.orig
      if (next !== cur) { rec.shown = next; el.setAttribute(a, next) }
      continue
    }
    if (lang !== 'ru') { m?.delete(a); continue }
    const shown = tr(cur)
    if (shown === cur) { m?.delete(a); continue }
    if (!m) { m = new Map(); attrRec.set(el, m) }
    m.set(a, { orig: cur, shown })
    el.setAttribute(a, shown)
  }
}

function sweep(root: Node): void {
  if (root.nodeType === 3) { doText(root as Text); return }
  if (root.nodeType !== 1) return
  const el = root as Element
  doAttrs(el)
  const w = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (n.nodeType === 3) doText(n as Text)
    else doAttrs(n as Element)
  }
}

export function startI18n(): void {
  if (started) return
  started = true
  document.documentElement.lang = lang
  const obs = new MutationObserver((list) => {
    obs.disconnect()
    for (const r of list) {
      if (r.type === 'characterData') doText(r.target as Text)
      else if (r.type === 'attributes') doAttrs(r.target as Element)
      else r.addedNodes.forEach((n) => sweep(n))
    }
    obs.observe(document.body, cfg)
  })
  const cfg: MutationObserverInit = { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] }
  sweep(document.body)
  obs.observe(document.body, cfg)
}
