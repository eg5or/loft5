# Цифровой двойник LOFT5

В примере `examples/twin.mjs` работают симуляция, инженерная карта, история, тесты сценариев и демонстрация привязки торшера. Проверка Live в демо использует локальный макет. Она не читает данные дома и не отправляет команды реальным устройствам.

## Виртуальная квартира

```js
import { DigitalTwin, interiorTwin, mount } from 'loft5'

const twin = new DigitalTwin([
  { id: 'arco', room: 'living', kind: 'light', state: { on: true, brightness: 70 } },
  { id: 'shade', room: 'living', kind: 'curtain' },
  { id: 'air', room: 'living', kind: 'climate' },
  { id: 'inside', room: 'living', kind: 'presence', zone: { at: [3, 2], radius: 2 } },
  { id: 'robot', room: 'living', kind: 'robot' },
], { hour: 18, route: [[3.5, 4], [3.5, 2], [3.5, 1.6]] })

// stage и plan передаёт приложение. Здесь используются ID из Residence 01.
const view = mount(stage, plan, {
  storageKey: false,
  plugins: [interiorTwin(twin, { lights: ['arco'], curtains: { park: 'shade' }, robot: 'robot' })],
  onUse: ({ id }) => {
    if (twin.mode === 'simulation' && id === 'arco') twin.set(id, { on: !twin.read(id)?.on })
  },
})
twin.set('shade', { target: 35 })
twin.set('robot', { on: true })
twin.environment(20, 'rain')
view.configure({ hour: twin.hour, weather: twin.weather })

function tick(dtSeconds) {
  twin.observe([view.world.position.x, view.world.position.z])
  twin.step(dtSeconds)
}
```

Вызывайте `tick` из таймера приложения, например каждые 125 мс с фактическим интервалом. Одного вызова `step` на логический такт достаточно. Для изменения света дня передавайте время и погоду в `configure` при заметном изменении. Перед уходом остановите таймер и вызовите `view.dispose()`.

- `read(id)` возвращает замороженный снимок или `undefined`. Получайте следующий снимок после изменения. Набор численных полей, границы значений и доступные виды устройств заданы в [twinState.ts](../src/twinState.ts).
- `light` принимает `on`, `brightness` от 0 до 100, `kelvin`, `color` вида `#rrggbb`. Для `curtain` и `window` поле `position` задаёт открытие сразу, поле `target` запускает перемещение. 100 означает полное открытие.
- Для `presence` и `motion` можно задать сектор через `at`, `radius`, `yaw`, `fov` и список непрозрачных отрезков `blockers`. Оси совпадают с планом. Наблюдатель один, `observe(null)` означает выход. Присутствие снимается сразу, движение удерживается три секунды. Расчёт двухмерный и приблизительный.
- `climate` показывает модель температуры, относительной влажности и CO₂. На неё влияют окно, вытяжка, присутствие и оборудование в этой же комнате. Расчёты ватт, освещённости и климата подходят для демонстрации. Они не заменяют измерений.
- `robot` движется по заданным точкам со скоростью 0,34 м/с и возвращается к первой точке тем же путём. Выключение ставит его на паузу. Маршрут задаёт проект с учётом зазоров. После перестановки мебели его нужно проверить заново.
- В 3D плагин `interiorTwin` отображает явно привязанные лампы, телевизор, шторы и робота. Для остальных устройств приложение читает состояние через `read` и выводит его в собственную панель или свою анимацию.

## История и сценарии

`timeline(24)` возвращает последние 24 изменения по времени. `seek(seconds)` переводит интерфейс в режим просмотра. Границы интервала доступны через `firstTime` и `now`. Текущая позиция доступна через `seconds`. При просмотре виртуальная симуляция приостанавливается, а поток Live продолжает обновлять последнюю точку. `resume()` возвращает к ней. Управление после просмотра нужно заново включить явно.

Журнал хранится в оперативной памяти. Нижняя граница смещается после 580 блоков, блок содержит до 128 изменений или около пяти минут наблюдения. При смене источника начинается новый журнал. Для воспроизведения ранее подготовленного локального отрезка доступны только чтение и перемотка.

```js
import { reviewTwinHistory, sandboxExamples } from 'loft5'

const recording = reviewTwinHistory(
  [{ id: 'arco', room: 'living', kind: 'light' }],
  [
    { time: 30, id: 'arco', patch: { on: true } },
    { time: 120, id: 'arco', patch: { on: false } },
  ],
  300,
)
recording.seek(60)
console.log(recording.read('arco').on)
console.table(sandboxExamples())
```

Время отсчитывается от начала записи в секундах. Загружайте только отсортированные обезличенные события с локальными ID, максимум 36 000 за сутки. Событие `{available:false}` обозначает потерю данных. Историю из Home Assistant автоматически не загружаем.

`runSandbox({devices,rules,events,until,settings})` создаёт собственную симуляцию без транспорта. Правило содержит `name`, условия `when`, необязательные часы `hours`, задержку `hold` и изменения `then`. Сравнения поддерживают равенство, строго больше и строго меньше. Условия пересчитываются на входных событиях, срабатываниях таймеров и в конце опыта. Для проверки границы суток или перехода температуры задайте наблюдения в нужные моменты. Входное событие имеет приоритет при совпадении с таймером. Шесть рабочих сценариев приведены в [twinSandbox.ts](../src/twinSandbox.ts). Загрузка YAML и выполнение произвольных автоматизаций Home Assistant здесь не предусмотрены.

## Привязки в Studio

Откройте автономный `Studio.html` на доверенном устройстве. В свойствах выбранного предмета раскройте **Home Assistant**. Введите ID сущности целиком и нажмите **Привязать**. Для замены исправьте ID и нажмите **Обновить**. Кнопка **Отвязать** удаляет связь с выбранным предметом. Флажок **Свет в симуляции** меняет только виртуальную сцену.

| Предмет | Тип в `DigitalTwin` | Пример ID сущности |
| --- | --- | --- |
| Светильник | `light` | `light.fixture` |
| Телевизор | `tv` | `media_player.screen` |
| Колонка | `speaker` | `media_player.audio` |
| Вентилятор | `fan` | `fan.desk` или `switch.vent` |

Studio проверяет формат ID, тип устройства и отсутствие повторов. В проекте может быть до 128 привязок. Редактор не подключается к Home Assistant и не проверяет наличие сущности. Не вводите адрес сервера и токен. Привязки существуют только в памяти вкладки, отдельно от автосохранения, JSON плана, HTML и истории правок.

Нажмите **Скачать привязки** до перезагрузки страницы или смены проекта. Файл `LOFT5-bindings.private.json` содержит массив `bindings` с локальными ID, ID сущностей и `control: false`. Храните его отдельно от сцены. Удаление предмета сбрасывает его привязку. Отмена удаления возвращает только предмет. Загрузка проекта, даже с теми же ID, и переход через неё в истории сбрасывают все привязки.

В доверенном процессе создайте `DigitalTwin` с ID из исходного плана и типами из таблицы. Из скачанного файла прочитайте только `bindings`, адрес задайте на хосте. В примере используется вымышленный сервер и уже созданный экземпляр `twin`.

```js
import { readFile } from 'node:fs/promises'
import { createTwinBridge } from 'loft5/twin-bridge'

const { bindings } = JSON.parse(await readFile(privatePath, 'utf8'))
const bridge = createTwinBridge(twin, {
  baseUrl: 'https://home.invalid',
  bindings: bindings.map(({ id, entityId }) => ({ id, entityId, control: false })),
})
```

## Частный Node-адаптер

[Адаптер](../bin/twin-bridge.mjs) использует [REST API Home Assistant](https://developers.home-assistant.io/docs/api/rest/). Он не открывает сетевых портов и не входит в прогулку HTML. Его следует создавать в доверенном процессе рядом с частным приложением. Авторизация владельца, отдельный канал от сервера к интерфейсу и проверка прав каждого пользователя относятся к этому приложению.

Привязки передаются в коде доверенного хоста или читаются из отдельного локального JSON. Храните их вне репозитория и файлов сцены. Пример формата содержит вымышленные значения.

```json
{
  "baseUrl": "https://home.invalid",
  "bindings": [
    { "id": "arco", "entityId": "light.fixture" },
    { "id": "shade", "entityId": "cover.blind" },
    { "id": "air", "entityId": "sensor.room_temp", "field": "temperature" },
    { "id": "robot", "entityId": "vacuum.cleaner", "zone": { "attribute": "current_room", "rooms": { "21": "living" } } }
  ]
}
```

Только процесс Node получает `LOFT5_HA_TOKEN` через окружение. Передавайте доверенный HTTPS-адрес без пути и параметров. HTTP допускается исключительно для численного loopback. Установите минимально необходимые права на стороне Home Assistant и храните токен в секретах хоста. Внешний файл конфигурации не должен содержать исполняемый код или транспорт.

```js
// Вызов из модуля в корне исходников на частном хосте.
import { readFile } from 'node:fs/promises'
import { createTwinBridge } from './bin/twin-bridge.mjs'

const { baseUrl, bindings } = JSON.parse(await readFile(privatePath, 'utf8'))
const bridge = createTwinBridge(twin, { baseUrl, bindings })
await bridge.start() // вызывать после явного выбора Live
// Основной цикл приложения вызывает twin.step(dtSeconds).
// При уходе пользователя или остановке хоста
bridge.stop()
twin.simulate()
```

- По умолчанию запускается только чтение. Каждое разрешённое устройство получает собственный запрос состояния. Интервал между циклами 5 с, таймаут запроса 4 с. Для ручного обновления используйте `await bridge.poll()`. Если одно из наблюдений недоступно, метод вернёт `false`. Проверяйте `bridge.running` и `read(id)?.available` отдельно.
- Одна привязка соответствует одному локальному ID и одной сущности. Для нескольких датчиков комнаты используйте разные ID. К полям числовых датчиков относятся `temperature`, `humidity`, `co2`, `lux`, `watts`, `remaining` и `battery`. Время работы в секундах, температура в °C. Реальное положение пылесоса по названию комнаты не рассчитывается. Показывайте только известную зону. Точки маршрута относятся к симуляции.
- Для собственного потока используйте `const generation = twin.connect(ids)` и `twin.ingest(id, patch, seq, generation)`. Для каждого устройства нужен возрастающий номер снимка и регулярное подтверждение состояния. После 90 с без данных очередной `step` выставит `available:false`. Не показывайте последнее известное значение как актуальное. При ошибке авторизации адаптер останавливается.
- Реальные команды по умолчанию отключены. Только после отдельного решения владельца на конкретной привязке `light` допускается `control:true`. Для начала сеанса нужен дополнительный вызов `bridge.enableControl()`. Убедитесь, что приложение показывает получателя и действие и требует отдельного подтверждения владельца. Сначала получите `const ticket = twin.request(id, on)`. Если билет выдан, вызывайте `await twin.confirm(ticket)` только при явном согласии. При отмене вызывайте `twin.cancel()`. Билет рассчитан на одно действие и 15 секунд. Это локальный идентификатор ожидающего действия, для авторизации он не используется.
- Адаптер запрашивает новое состояние после единственной команды включения или выключения лампы. При отсутствии подтверждения управление отключается. Параметры, сервисы и произвольные объекты команд из плана не принимаются. `bridge.disableControl()` запрещает новые команды, `bridge.stop()` прекращает опросы. Остановка не отменяет действие, уже принятое устройством.
- Не записывайте Live в браузерные сохранения виртуальной квартиры. Используйте `storageKey:false`, не включайте частные события в сборку, диагностику и телеметрию.

## Проверка без сети

После компиляции выполните `node --test tests/twin.test.mjs tests/bridge.test.mjs tests/studio-bindings.test.mjs`. Фиктивные ответы REST покрывают чтение, таймаут, остановку, отказы и проверку следующего снимка. После `npm run build:demo` запустите `node tools/bindings-check.mjs` для проверки Studio на широком и мобильном экранах в автономном Chromium. Тесты не используют реальные устройства.

## English summary

Create a `DigitalTwin` with local device IDs and drive `step` in elapsed seconds from one application clock. Connect `interiorTwin` only to explicitly mapped scene objects. Use `seek` and `resume` for the current session, `reviewTwinHistory` for offline observations, and `runSandbox` for isolated declarative rules. The example uses simulated data. Studio can prepare read-only bindings for lamps, TVs, speakers and fans offline. Download the private JSON before reloading or changing projects. Keep it separate from the plan and HTML. The Node-only adapter reads individual Home Assistant entities only after explicit startup and opens no network listener. Control is opt-in per light and per session. A ticket must be individually confirmed and the adapter checks a new state snapshot. Actual installation, user authentication and real hardware acceptance are separate host responsibilities.
