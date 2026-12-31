const lang = document.querySelector('.lang')
const copy = Array.from(document.querySelectorAll('[data-ru]'), (node) => [node, node.textContent])
const originalTitle = document.title
function setLanguage(ru) {
  document.documentElement.lang = ru ? 'ru' : 'en'
  document.title = ru ? 'LOFT5 · Прогулка по квартире из плана в браузере' : originalTitle
  for (const [node, en] of copy) node.textContent = ru ? node.dataset.ru : en
  lang.textContent = ru ? 'EN' : 'RU'
  lang.setAttribute('aria-label', ru ? 'English' : 'Русский')
  document.querySelector('#docs').href =
    'https://github.com/eg5or/loft5/' + (ru ? 'blob/main/README.ru.md' : '#build-a-space')
}
lang.onclick = () => setLanguage(document.documentElement.lang !== 'ru')
setLanguage(navigator.language.startsWith('ru'))
const frames = document.querySelectorAll('[data-image]')
for (const button of frames)
  button.onclick = () => {
    document.querySelector('.poster').src = 'media/' + button.dataset.image + '.jpg'
    for (const other of frames) other.setAttribute('aria-pressed', String(other === button))
  }
