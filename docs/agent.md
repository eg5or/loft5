# Короткое задание и проверка

Запускайте команды в собранном проекте. Замените имена выходных файлов при повторном запуске.

```sh
node bin/loft5.mjs compose examples/capture/brief-80.json concept.json
node bin/loft5.mjs audit concept.json
node bin/loft5.mjs inspect concept.json living-1
node bin/loft5.mjs assets prop.camera
node bin/loft5.mjs build concept.json concept.html
```

В brief указывают общую площадь area в м² и от 1 до 10 комнат rooms в порядке размещения. Доступны living, bedroom, kitchen, office и bath. Средняя площадь одной комнаты от 10 до 60 м². Параметры height в метрах от 2,35 до 5, seed и style необязательны. Варианты отделки — warm-minimalism, nordic и graphite. Команда генерирует эскиз в один или два ряда с наружными окнами. Во всех случаях размеры расчётные. Для существующей квартиры используйте [обмеры](capture.md).

Список warnings указывает пропущенные предметы. Когда вся группа не помещается, вместо идентификатора модели передаётся назначение комнаты. CLI задаёт отдельный идентификатор каждой квартире. Для воспроизводимого ID при прямом вызове compose передайте свой id.

Команда audit проверяет схему, объекты без опоры, потенциально растянутые модели, доступные пути и результат действий. Пропорции оцениваются сравнением размеров с номинальными. Это подсказка для осмотра текстур. Проход рассчитан по сетке на нижнем уровне. Проверьте настилы и сложные контакты отдельно. Через MCP инструмент audit_scene возвращает только статическую сводку без прохода. При изменениях используйте walk с исходным отчётом и изучите регрессии. Для визуальной проверки используйте diagnose. Режимы требуют локальной установки Chromium.

## Личная коллекция

Храните манифест и модели вне репозитория в отдельной директории. Пример файла manifest.json приведён ниже.

```json
{"version":1,"assets":[{"id":"local.shelf","model":"shelf.glb","proxy":"shelf.library","size":[1.2,2.38,0.35],"source":"Авторская модель","license":"private"}]}
```

Команда `node bin/loft5.mjs library /path/to/manifest.json` проверяет наличие локальных файлов, размеров, указаний авторства и лицензии. Дополнительно допустимы поля low (GLB), preview (PNG, WebP, JPEG с расширением jpg), sound (OGG или WAV). В индекс попадают ID, встроенная модель замены, габариты, обозначение лицензии и объём файлов. Просмотрщик не загружает файлы манифеста автоматически. Проверка структуры не удостоверяет права или корректность GLB. Для вставки используйте `instantiate('shelf.library','bookcase',[2,1])` и подключите внешний меш отдельно в коде частного проекта.

## Quick reference

Use compose for a speculative concept only. Supply 1–10 room roles from living, bedroom, kitchen, office and bath, with 10–60 m² average room area. Inspect warnings before accepting skipped furniture. For measured sites prefer calibrated capture. Run CLI audit for validation and an actual traversal. MCP audit_scene only checks structure, assets and proportions. Use assets for physical and behavioural metadata. Private manifests index optional local assets and do not load, embed or redistribute them. For comparison use walk with a saved baseline, then diagnose from matching angles and check upper levels separately.
