// Shared between the browser and the local service. Positions are zero-based UTF-16.
export function tokenAt(source, offset) {
  if (typeof source !== 'string' || !Number.isInteger(offset) || offset < 0 || offset > source.length) return null
  let start = offset, end = offset
  while (start > 0 && /\w/.test(source[start - 1])) start--
  while (end < source.length && /\w/.test(source[end])) end++
  const symbol = source.slice(start,end)
  if (!/^[a-zA-Z_]\w{0,191}$/.test(symbol) || reserved.has(symbol)) return null
  const line = source.lastIndexOf('\n', start - 1) + 1
  const row = source.slice(0, line).split('\n').length - 1
  return { offset:start, symbol, row, col:start-line }
}

const reserved = new Set('and break do else elseif end false for function goto if in local nil not or repeat return then true until while'.split(' '))

export function positions(source, points) {
  const lines = source.split('\n')
  const starts = []
  let start = 0
  for (const line of lines) { starts.push(start); start += line.length + 1 }
  return points.map(offset => {
    let a = 0, b = starts.length
    while (b-a>1) {
      const mid = (a+b)>>1
      if (starts[mid] <= offset) a = mid
      else b = mid
    }
    return { row:a, col:offset-starts[a], offset, line:lines[a].replace(/\r$/,'') }
  })
}

export function inspectBuffer(core, source, file, offset) {
  const token = tokenAt(source,offset)
  if (!token) return null
  const { symbol } = token
  const info = core.navigation('navigate',source,token.offset,symbol)
  let offsets = info.offsets, decl = info.declaration
  if (info.mode === 'definition' && !offsets) {
    decl = core.sameDocumentDefinition(source,token.offset,symbol)
    if (decl !== undefined) offsets = [decl]
  }
  const result = { ...token, mode:info.mode }
  if (offsets) {
    const locations = positions(source,offsets).map(hit=>({...hit,file}))
    const lines = source.split(/\r?\n/)
    const [def] = positions(source,[decl])
    const doc = core.documentation(i=>lines[i],def.row,def.col,symbol)
    result.local = { ...result, locations, doc, docOffsets:[...new Set([token.offset,decl,...(info.uses || [])])],
      total:locations.length, retained:locations.length, decision:'lexical', cache:'bypass', sent:0, modelMs:0 }
  } else if (info.calls) result.confirmed = positions(source,info.calls).map(({row,col})=>({row,col}))
  return result
}
