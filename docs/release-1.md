# LOFT5 1.0.2 · первый публичный выпуск

Поддерживаемая граница API 1.x проходит по экспортам пакета, формату плана версии 1, операциям CLI из `loft5 --help` и их документированным результатам. Дополнительные поля в отчётах допустимы. Внутренние файлы dist и разметка плеера могут измениться. Дополнения `loft5/pack-loader` и `loft5/twin-bridge` поставляются отдельно от основного API. Второе предназначено для Node.js. Для просмотра нужен WebGL 2.

## Начало отдельного проекта

Начните в пустой папке рядом с полученным архивом. Потребуется Node.js 22.12 или новее. [Скачайте архив](https://github.com/eg5or/loft5/releases/download/v1.0.2/loft5-1.0.2.tgz) из GitHub Releases. Для первого получения зависимостей нужен доступ к реестру либо заранее заполненный кеш npm.

```sh
npm init -y
npm install --ignore-scripts ../loft5-1.0.2.tgz
npx --no-install loft5 create room.json residence
npx --no-install loft5 validate room.json
npx --no-install loft5 audit room.json
npx --no-install loft5 build room.json walk.html
npx --no-install loft5 preview room.json
```

Команда preview выводит адрес на этом компьютере. Остановите её сочетанием Ctrl+C. Файл walk.html можно открыть отдельно. В каталоге установленного пакета есть примеры, инструкции и навыки. Визуальный редактор и демонстрации собираются в исходном проекте командой `npm run build:demo`. Для обработки схем и браузерной диагностики требуется Chromium от Playwright.

## Переход и откат

1. Скопируйте план и сохраните старую сборку. Для браузерных сохранений сохраняйте адрес сайта, профиль браузера и ключ хранения. У нового проекта должен быть свой идентификатор. Не заменяйте оригиналы при импорте.
2. Проверьте копию через validate и walk. Сопоставьте обход с предыдущим отчётом и сравните ракурсы при одинаковых настройках света. Для сравнения двух версий с записью в одном браузере используйте отдельный профиль либо отключите сохранение через storageKey со значением false.
3. Версия движка, версия плана и формат сохранения независимы. Планы 0.8 и 0.9 с version 1 открываются без преобразования. Поддержано чтение сохранений 1 и 2. Текущая запись использует 2. Объекты, изменившие форму или назначение, могут вернуться в исходное состояние. Проверьте [ограничения](persistence.md). Тест миграции использует сохранение, сформированное движком 0.8.0.
4. Для возврата используйте сохранённый план, старую сборку и соответствующее хранилище. Старый клиент может не знать новые поля. Восстановление из профиля другого сайта не выполняется.

## Сборка из исходников

```sh
npm ci
npx playwright install chromium
LOFT5_BROWSER_TESTS=1 npm run check
node tools/studio-check.mjs
node tools/bindings-check.mjs
node tools/twin-check.mjs
npm pack --ignore-scripts
npm run check:package -- ./loft5-1.0.2.tgz
```

Приёмка сверяет файлы архива с рабочим деревом и перечнем разрешённых путей. Затем создаёт временный проект, устанавливает архив с отключёнными сценариями npm из локального кеша, проверяет типы, обмер, свет, мебель, обход, возврат из HTML и локальный предпросмотр. Для сравнения архивов используйте одну версию Node.js, npm, одинаковый lock-файл и чистую сборку. Проверка не оценивает производительность любого компьютера и не подтверждает обмеры на месте.

См. [условия использования](../LICENSE), [сторонние компоненты](../THIRD_PARTY.md), [проверку затрат](trial.md), [инженерный вид](utilities.md).

## English quick start

Use the first command block in a fresh project. The installed package includes the runtime, CLI, examples, docs and agent guides. Build the offline Studio, Twin and showcase pages in a source checkout. Keep project IDs and storage keys stable on upgrade. Back up the plan, browser storage and previous viewer together. A 1.x consumer can rely on the package exports and documented CLI fields. Accept additional report fields and avoid importing internal files. The engine reads plan version 1 and save versions 1 and 2, and writes save version 2. A private trial should use isolated storage. The public examples use fictional spaces and simulated devices. See [LICENSE](../LICENSE) for the terms of this release.

## Что проверено

В 1.0.0 прошли 190 тестов. При отдельном обходе Residence 01 проверено 1475 шагов и 63 действия, в Atelier 01 — 780 шагов и 64 действия. Для обеих сцен проверены фоновый режим и возврат. Диагностические кадры просмотрены выборочно. Проверка не гарантирует идеальное положение каждой руки или всех предметов.

Автономные страницы открывались в Chromium 153, Firefox 155 и WebKit 26.6 на одном Mac. Использованы окна 1240 × 790 и 390 × 824, второе с эмуляцией сенсорного ввода. Проверены отрисовка WebGL 2, смена времени и погоды, четыре сцены, Twin, Architecture и запуск редактора. Редактирование, импорт обмеров и экспорт привязок отдельно проверены в Chromium. Физические смартфоны, браузер Safari на iOS и слабые видеокарты остаются вне этого прогона.

В Residence 01 на Apple M3 Pro и Chromium 153 с Metal, профилем High, DPR 1 и нативным буфером 3840 × 2160 оба прогона по 256 кадров дали 60 FPS и в ясную погоду, и с дождём. На втором проходе p95 интервала между отрисованными кадрами составил 16,7 мс. Время запуска и длительный нагрев этим тестом не измеряются. Результат относится к демонстрации движка.

```sh
npx playwright install chromium firefox webkit
node tools/compatibility.mjs chromium
node tools/compatibility.mjs firefox
node tools/compatibility.mjs webkit
node tools/residence-bench.mjs --native --sizes 3840x2160
node tools/residence-bench.mjs --native --sizes 3840x2160 --weather rain
```

Команды измерения частоты кадров настроены на Metal. При повторении установки без сети укажите в npm тот же реестр, из которого заполнен кеш.
