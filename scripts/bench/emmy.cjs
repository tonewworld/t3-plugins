// Run only as a VS Code extension test in the profile created by run.mjs.
const vscode = require('vscode')
const path = require('node:path')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const {setTimeout:delay} = require('node:timers/promises')
const {pathToFileURL} = require('node:url')

exports.run = async () => {
  const dir = process.env.V3CORK_SAMPLE
  const {sample, codeRoot} = await import(pathToFileURL(path.join(__dirname,'meter.mjs')).href)
  const {workspace, window, commands, extensions} = vscode
  let focused = window.state.focused
  const listener = window.onDidChangeWindowState(e => { focused ||= e.focused })
  try {
    const root = workspace.workspaceFolders[0].uri.fsPath
    assert.equal(root,path.join(dir,'Orbit'))
    const instance = codeRoot()
    const emmy = extensions.getExtension('tangzx.emmylua')
    const data = {version:vscode.version,emmy:emmy.packageJSON.version, definition:[], references:[]}
    const main = await workspace.openTextDocument(path.join(root,'Main.lua'))
    await window.showTextDocument(main)
    await emmy.activate()
    await delay(20000)
    const decl = vscode.Uri.file(path.join(root,'Orbit.lua'))
    const call = main.positionAt(main.getText().indexOf('clampOrbitLaps'))
    const def = new vscode.Position(1,'function Orbit:'.length)
    const check = (loc,uri,pos) => {
      assert.equal((loc.uri ?? loc.targetUri).fsPath,uri.fsPath)
      assert.ok((loc.range ?? loc.targetSelectionRange).contains(pos))
    }
    for (let i=0; i<11; i++) {
      const start = performance.now()
      const hits = await commands.executeCommand('vscode.executeDefinitionProvider',main.uri,call)
      data.definition.push(performance.now()-start)
      assert.equal(hits.length,1)
      check(hits[0],decl,def)
    }
    const target = await workspace.openTextDocument(decl)
    await window.showTextDocument(target)
    for (let i=0; i<11; i++) {
      const start = performance.now()
      const refs = await commands.executeCommand('vscode.executeReferenceProvider',decl,def)
      data.references.push(performance.now()-start)
      const uses = refs.filter(loc => !(loc.uri.fsPath===decl.fsPath && loc.range.contains(def)))
      assert.equal(uses.length,1)
      check(uses[0],main.uri,call)
    }
    await delay(5000)
    data.footprint = await sample(dir,[instance],true)
    assert.equal(focused,false,'Test acquired focus')
    fs.writeFileSync(path.join(dir,'code.json'),JSON.stringify(data))
  } catch(error) {
    fs.writeFileSync(path.join(dir,'failure.txt'),String(error.stack))
    throw error
  } finally {
    listener.dispose()
  }
}
