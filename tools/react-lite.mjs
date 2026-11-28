/**
 * A tiny React stand-in used only by the Client interaction tests.
 *
 * It supports exactly what client.js needs: function components, host elements,
 * useState / useEffect / useMemo / useRef / useCallback keyed by render path, a
 * re-render loop, and helpers to find a node and fire an event on it. It is not
 * a React clone and is never shipped — it exists so “click 移除 / click a file in
 * the tree” can be verified instead of asserted by reading the source.
 */

function sameDeps(a, b) {
  if (a === b) return true
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
  return a.every((item, index) => Object.is(item, b[index]))
}

export function nodeText(node) {
  if (!node) return ''
  if (node.host === '#text') return node.text
  // Component nodes already render their children; reading props.children too
  // would count every label twice.
  const direct =
    !node.component && node.props && typeof node.props.children === 'string' ? node.props.children : ''
  const parts = [direct]
  for (const child of node.children || []) parts.push(nodeText(child))
  return parts.filter(Boolean).join(' ')
}

export function createRuntime() {
  let root = null
  let tree = null
  let renders = 0
  let dirty = false
  const instances = new Map()
  const stack = []
  let effectJobs = []

  const React = {
    createElement(type, props, ...children) {
      const flat = children.flat(8).filter((child) => child !== null && child !== undefined && child !== false && child !== true)
      return { __el: true, type, props: props || {}, children: flat }
    },
    useState(initial) {
      const instance = current()
      const index = instance.cursor++
      if (!(index in instance.hooks)) instance.hooks[index] = { value: typeof initial === 'function' ? initial() : initial }
      const slot = instance.hooks[index]
      const setter = (next) => {
        const value = typeof next === 'function' ? next(slot.value) : next
        if (Object.is(value, slot.value)) return
        slot.value = value
        dirty = true
      }
      return [slot.value, setter]
    },
    useRef(initial = null) {
      const instance = current()
      const index = instance.cursor++
      if (!(index in instance.hooks)) instance.hooks[index] = { current: initial }
      return instance.hooks[index]
    },
    // Modal anchors before paint; in this test runtime layout effects share the
    // deterministic effect queue, with no browser paint between the two states.
    useLayoutEffect(factory, deps) {
      React.useEffect(factory, deps)
    },
    useMemo(factory, deps) {
      const instance = current()
      const index = instance.cursor++
      const slot = instance.hooks[index]
      if (!slot || !sameDeps(slot.deps, deps)) instance.hooks[index] = { deps, value: factory() }
      return instance.hooks[index].value
    },
    useCallback(factory, deps) {
      // The value itself is the function; useMemo would call it.
      return React.useMemo(() => factory, deps)
    },
    useEffect(factory, deps) {
      const instance = current()
      const index = instance.cursor++
      const slot = instance.hooks[index]
      if (!slot || !sameDeps(slot.deps, deps)) {
        if (slot && typeof slot.cleanup === 'function') {
          try {
            slot.cleanup()
          } catch {
            /* cleanup noise is not a test failure */
          }
        }
        instance.hooks[index] = { deps, cleanup: undefined, pending: true }
        effectJobs.push(() => {
          const cleanup = factory()
          const saved = instance.hooks[index]
          if (saved) saved.cleanup = typeof cleanup === 'function' ? cleanup : undefined
        })
      }
    },
  }

  let currentInstance = null
  const current = () => currentInstance

  function renderElement(element, path) {
    if (element === null || element === undefined || element === false || element === true) return null
    if (Array.isArray(element)) {
      const out = []
      element.forEach((item, index) => {
        const node = renderElement(item, `${path}[${index}]`)
        if (node) out.push(node)
      })
      return out
    }
    if (typeof element === 'string' || typeof element === 'number') return { host: '#text', text: String(element), children: [], props: {} }
    if (!element.__el) return { host: '#raw', text: String(element), children: [], props: {} }

    if (typeof element.type === 'function') {
      let instance = instances.get(path)
      if (!instance) {
        instance = { hooks: {}, component: element.type, cursor: 0 }
        instances.set(path, instance)
      }
      instance.cursor = 0
      // React folds children into props; components here read props.children.
      const childProps =
        element.children.length === 0
          ? element.props
          : { ...element.props, children: element.children.length === 1 ? element.children[0] : element.children }
      instance.props = childProps
      const previous = currentInstance
      currentInstance = instance
      let child = null
      instance.error = undefined
      try {
        child = element.type(childProps)
      } catch (error) {
        instance.error = error
        child = null
      }
      currentInstance = previous
      const node = { host: null, component: element.type, name: element.type.name || 'Component', props: childProps, children: [] }
      const rendered = renderElement(child, `${path}/c`)
      if (Array.isArray(rendered)) node.children = rendered
      else if (rendered) node.children = [rendered]
      return node
    }

    const node = { host: element.type, props: element.props, children: [] }
    element.children.forEach((child, index) => {
      const rendered = renderElement(child, `${path}<${element.type}>${index}`)
      if (Array.isArray(rendered)) node.children.push(...rendered.filter(Boolean))
      else if (rendered) node.children.push(rendered)
    })
    return node
  }

  function renderOnce() {
    renders += 1
    dirty = false
    effectJobs = []
    tree = renderElement(root, 'root')
    const jobs = effectJobs
    effectJobs = []
    for (const job of jobs) job()
    return tree
  }

  function settle(limit = 16) {
    let out = renderOnce()
    let guard = 0
    while (dirty && guard++ < limit) out = renderOnce()
    return out
  }

  function walk(node, visit, depth = 0) {
    if (!node) return
    visit(node, depth)
    for (const child of node.children || []) walk(child, visit, depth + 1)
  }

  /** Mount timer stubs onto the passed object so client.js's global
   *  setInterval/clearInterval etc. resolve to the controlled versions
   *  instead of Node's native (which blocks tests for real ms). */
  function installTimersOn(target) {
    target.setTimeout = globalSetTimeout
    target.clearTimeout = globalClearTimeout
    target.setInterval = globalSetInterval
    target.clearInterval = globalClearInterval
  }

  const api = {
    React,
    get renders() {
      return renders
    },
    mount(element) {
      instances.clear()
      root = element
      return settle()
    },
    update(element) {
      root = element
      return settle()
    },
    settle,
    tree: () => tree,
    findAll(predicate) {
      const out = []
      settle()
      walk(tree, (node) => {
        if (predicate(node)) out.push(node)
      })
      return out
    },
    find(predicate) {
      return api.findAll(predicate)[0] || null
    },
    findByText(text) {
      return api.find((node) => node.host === '#text' && node.text === text) || api.find((node) => nodeText(node).includes(text))
    },
    buttons(label) {
      return api.findAll((node) => node.host === 'button' && nodeText(node).includes(label))
    },
    button(label) {
      return api.buttons(label)[0] || null
    },
    components(name) {
      return api.findAll((node) => node.component && node.name === name)
    },
    text(node) {
      return nodeText(node || tree)
    },
    fire(node, prop = 'onClick', event = { stopPropagation() {}, preventDefault() {} }) {
      if (!node) throw new Error('fire: node is missing')
      // Firing a component node means firing the interactive element it renders.
      let target = node
      if (!target.props || typeof target.props[prop] !== 'function') {
        const found = []
        walk(target, (child) => {
          if (child.props && typeof child.props[prop] === 'function') found.push(child)
        })
        if (!found.length) throw new Error('fire: nothing in <' + (node.name || node.host) + '> handles ' + prop)
        target = found[0]
      }
      const result = target.props[prop](event)
      settle()
      return result
    },
    errors() {
      const out = []
      for (const instance of instances.values()) if (instance.error) out.push(instance.error)
      return out
    },
    inputs() {
      return api.findAll((node) => node.host === 'input' || node.host === 'textarea' || node.host === 'select')
    },
  }

  return api
}
