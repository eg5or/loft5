// Only devices with a corresponding DigitalTwin kind and bridge observation.
const domains = {
  light: ['light'],
  tv: ['media_player'],
  speaker: ['media_player'],
  fan: ['fan', 'switch'],
}

export function bindingKind(object) {
  if (!object || object.id === '@environment') return
  if (object.type === 'lamp') return 'light'
  if (object.type !== 'box') return
  switch (object.asset) {
    case 'appliance.tv':
      return 'tv'
    case 'appliance.speaker':
      return 'speaker'
    case 'appliance.fan':
      return 'fan'
  }
}

export function bindingHint(kind) {
  return domains[kind].map((domain) => domain + '.…').join(' или ')
}

// This store owns all private data. Never decorate a plan, an object or a history record.
export function studioBindings(history) {
  const values = new Map()
  const starts = new WeakSet()
  const kindOf = (id) => bindingKind(history.plan.objects.find((o) => o.id === id))

  function assign(id, entityId) {
    const kind = kindOf(id)
    if (!kind) throw Error('Выберите светильник, телевизор, колонку или вентилятор')
    const match = typeof entityId === 'string' && /^([a-z_]+)\.([a-z0-9]+(?:_[a-z0-9]+)*)$/.exec(entityId)
    if (!match || match[2].length > 200)
      throw Error(
        'После точки укажите до 200 знаков. Используйте строчные латинские буквы, цифры и одиночные подчёркивания.',
      )
    if (!domains[kind].includes(match[1])) throw Error('Для этого предмета подходит ' + bindingHint(kind))
    for (const [other, value] of values)
      if (other !== id && value.entityId === entityId)
        throw Error('Эта сущность уже привязана к другому предмету')
    if (values.size >= 128 && !values.has(id)) throw Error('В одном файле может быть до 128 привязок')
    values.set(id, { kind, entityId })
  }

  function edited(newProject = false) {
    if (newProject) {
      starts.add(history.plan)
      values.clear()
    }
    for (const [id, value] of values) if (kindOf(id) !== value.kind) values.delete(id)
  }

  // A history jump may cross a load, or a deletion followed by reuse of the same ID.
  function go(to) {
    if (!Number.isInteger(to) || to < 0 || to >= history.names.length) return
    const direction = Math.sign(to - history.index)
    while (values.size && history.index !== to) {
      const before = history.plan
      history.go(history.index + direction)
      if (starts.has(direction > 0 ? history.plan : before)) values.clear()
      else edited()
    }
    history.go(to)
  }

  return {
    assign,
    edited,
    go,
    get size() {
      return values.size
    },
    get: (id) => values.get(id)?.entityId,
    remove: (id) => values.delete(id),
    clear: () => values.clear(),
    snapshot() {
      if (!values.size) throw Error('Сначала привяжите предмет')
      return { bindings: Array.from(values, ([id, { entityId }]) => ({ id, entityId, control: false })) }
    },
  }
}
