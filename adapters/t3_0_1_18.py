"""T3 Code desktop v0.1.18 macOS arm64. Edit extracted *copies* only.

Each edit is tied to a file hash and a unique literal in that file. Variable names
below are private to this release. See the corresponding sources in apps/web/src.
"""
import hashlib
from . import workspace

INDEX = 'index-DUCFexyl.js'
HASHES = {
    **workspace.HASHES,
    'assets/main-Bg2NIYRp.js': 'f9b58045e8065aa07fcba2c268cc4eb01753d83966ea3e7f2826f37d2ebe2993',
    'assets/_chat.usage-d6FyXuyL.js': '412f273c0e1376e2ea838c6a7f8784b5783c84d90d4e3af298ef3bfea8451386',
    'assets/usagePagePreferences-CMY9CT-f.js': '36ff666b03d45070df511a9c345041157d90006404c69d552da52acc4108d392',
    'index.html': 'c047243ae467487f317f0ece29a68db653b15a971bddfbff4054fcdeacb694e1',
    'assets/' + INDEX: 'c4347e72bfb98d923486126ad696a90f92faf6cde95e14d4ba8d1d98efe67753',
    'assets/ChatView-C7QGXF8Z.js': '18134442ae2fe7a85bb198f8ea551ef8c585855c4947f87388fe001a596a278a',
    'assets/ChatMarkdown-BcFG7Ecq.js': 'b8db81359a4d423979db605cd63ed20a75df789987c67925bfa54a351f4d7eff',
    'assets/PierreEntryIcon-DWjsIoyw.js': '7280dd558f3f53bfb7db113e6c8d9a465fa72607ea9eb56f34453215206a4032',
    'assets/_chat.settings.appearance-BL3k4r88.js': 'e0a3a3dbd3006391f6afb7f89fe47625ca6825d42abad9d7ef1cb92bd8b54a64',
}


def once(text, old, new):
    if text.count(old) != 1:
        raise ValueError('T3 integration point changed: ' + old[:65])
    return text.replace(old, new)


def chat(text):
    imports = """
import * as localChat from "../plugins/compact-chat/index.js";
import * as localQuiet from "../plugins/quiet-details/index.js";
"""
    # Keep the model's offeredPromptSuggestion (Ru) and its Tab acceptance handler.
    text = once(text, 'Ru??r(z3),t[1318]', 'Ru??localChat.placeholder(r(z3)),t[1318]')
    text = once(text, 'tl=Y(el),nl=!o||F!==null', 'tl=Y(el),nl=localChat.hideMicrophone||!o||F!==null')
    text = once(text, 'Jl=dl.available||Bl||dl.busyElsewhere,',
                'Jl=!localChat.hideMicrophone&&(dl.available||Bl||dl.busyElsewhere),')
    # ChatView. Remove both header placements, the layout input and the details host.
    text = once(text, 'Pf=m?null:Ji,Ff;', 'localHidden=localQuiet.useHidden(Z,r1),Pf=m||localHidden?null:Ji,Ff;')
    text = once(text, 'u0=!Ja,d0;', 'u0=!Ja&&!localHidden,d0;')
    text = once(text, 'let h0=p0,g0=!ya,', 'let h0=localHidden||localChat.hidePanelButtons?null:p0,g0=!ya,')
    text = once(text, '(0,$.jsx)(KL,{anchor:Gn,handle:Ya,',
                '(0,$.jsx)(localQuiet.DetailsHost,{host:KL,react:Z,anchor:Gn,handle:Ya,')
    text = once(text, 'showThreadPanelControl:u0}', 'showThreadPanelControl:u0&&!localChat.hidePanelButtons,'
                'showTerminalControl:!localChat.hidePanelButtons}')
    # useRightPanelActions and the popover -> inline transfer in ThreadDetailsCard.
    text = once(text, 'function mw(e,t,n){return()=>{if(!e)return;',
                'function mw(e,t,n){return()=>{if(!e||localQuiet.mode()===`hidden`)return;')
    text = once(text, 'r.toggleThreadPanel(e,t)}}function hw',
                '(t===`inline`&&localQuiet.setInline(e,!n_(r.threadPanelVisibilityByThreadKey,e,t),r1))'
                '||r.toggleThreadPanel(e,t)}}function hw')
    text = once(text, 'r.setThreadPanelOpen(n,`inline`,!0)',
                'localQuiet.setInline(n,true,r1)||r.setThreadPanelOpen(n,`inline`,!0)')
    # Only disable the thread action, not the shared shortcut in other pickers.
    text = once(text, '"thread.pin":Yt,', '"thread.pin":localFlags.threadSlots?()=>false:Yt,')
    return FLAGS + imports + text


FLAGS = 'import {flags as localFlags} from "../plugins/options.js";\n'


def sidebar(text):
    # Sidebar.useSidebarOutlines + sidebar items. Only change the local view
    # and navigation order. Keep the original arrays for T3's server actions.
    text = 'import * as localSlots from "../plugins/thread-slots/index.js";\n' + text
    text = once(text, 'orderedThreadKeys:Zr}=kfe(', 'orderedThreadKeys:localOrder}=kfe(')
    text = once(text, 'loadedThreads:tn}),Qr=As(tn),',
                'loadedThreads:tn}),localList=localSlots.useSlots(Z,localOrder,Mr,qr,mn,br!==null),'
                'Zr=localList.order(localOrder),Qr=As(tn),')
    text = once(text, 'for(let e of Co)if(e.kind===`group`)',
                'for(let e of localList.project(Co))if(e.kind==="empty-slot")'
                'a.push(localSlots.empty(Z,e));else if(e.kind===`group`)')
    # Pass the existing SidebarPointerSensor options and context drag ref
    # through SortableThreadRow to the card. Preserve its native li and ref.
    text = once(text, 'F_e,{sortableId:i,contextDrag:Pa,',
                'F_e,{localSlot:localList.byKey.get(i),localSensor:Qa,localDragRef:At,'
                'sortableId:i,contextDrag:Pa,')
    text = once(text, ':Zr=t[358],Zr}),Sde=', ':Zr=t[358],localSlots.card(Z,Zr,e,sJ)}),Sde=')

    # No Pinned/Active drag boundaries or server-side reordering in slot mode.
    # Retain T3's separate project pinning and context drag to the composer.
    text = once(text, 'Pa=br!==null||Et?.contextDrag', 'Pa=localFlags.threadSlots||br!==null||Et?.contextDrag')
    text = once(text, 'Zo=e=>{if(br!==null)return;let t=e.collisions',
                'Zo=e=>{if(localFlags.threadSlots||br!==null)return;let t=e.collisions')
    for marker in ('pinned-header', 'pinned-divider', 'active-placeholder'):
        old = 'case`' + marker + '`:a.push('
        text = once(text, old, 'case`' + marker + '`:if(localFlags.threadSlots)break;a.push(')
    text = once(text, 'isPinned:t.pinnedAt!=null,dropVerb:',
                'isPinned:!localFlags.threadSlots&&t.pinnedAt!=null,dropVerb:')
    for config in ('f', 'N'):
        old = 'pinning:' + config + ',titleRegeneration:' + config
        text = once(text, old, 'pinning:!localFlags.threadSlots&&' + config + ',titleRegeneration:' + config)
    text = once(text, '_=U1({pinnedCount:g.length},i)', '_=localFlags.threadSlots?null:U1({pinnedCount:g.length},i)')
    text = once(text, 'Je=se(c)?(0,Q.jsxs)(_p,{disabled:!e.canPin,',
                'Je=!localFlags.threadSlots&&se(c)?(0,Q.jsxs)(_p,{disabled:!e.canPin,')

    # SidebarChrome. Keep Settings, Undo, pressure warnings, and the update pill.
    text = once(text, 'u&&!f.includes(`pullRequests`)?', '!localFlags.usage&&u&&!f.includes(`pullRequests`)?')
    text = once(text, 'd&&!f.includes(`issues`)?', '!localFlags.usage&&d&&!f.includes(`issues`)?')
    text = once(text, 'f.includes(`usage`)?null:', '!localFlags.usage&&f.includes(`usage`)?null:')
    text = once(text, 'onClick:S}),(0,Q.jsx)(hX,{icon:', 'onClick:S}),localFlags.usage?null:(0,Q.jsx)(hX,{icon:')

    # Sidebar.useThreadList. Strip only the rendered shelf. Preserve the search index.
    text = once(text, 'R={scopes:L,expanded:_,visibleCount:A}',
                'R={scopes:L,expanded:!localFlags.archive&&_,visibleCount:A}')
    text = once(text, 'settledThreads:I,workingShelfExpanded:x,',
                'settledThreads:localFlags.archive?[]:I,workingShelfExpanded:x,')
    text = once(text, 'unloadedSettledCount:z.unloadedCount(j.visibleThreads)',
                'unloadedSettledCount:localFlags.archive?0:z.unloadedCount(j.visibleThreads)')
    for kind in ('settled-header', 'settled-placeholder'):
        old = 'case`' + kind + '`:a.push('
        text = once(text, old, 'case`' + kind + '`:if(localFlags.archive)break;a.push(')

    # Sidebar.attemptSettle, also registered as settleAndAdvance. D is the native
    # confirmation setting, W = useThreadActions().archiveThread. Leave batch actions alone.
    text = once(text, 'let t=Kf(e);if(vt.current.has(t))return;vt.current.add(t);let a=ha(t,n.coSettlingKeys);',
                'let t=Kf(e);if(localFlags.archive&&!n.coSettlingKeys){'
                'const fail=description=>J.add(z_({type:"error",title:"归档未完成",description}));'
                'await localArchive({target:e,key:t,pending:vt.current,archive:W,'
                'confirm:D?()=>Di()?.dialogs.confirm("归档会话「"+(um(e)?.title??"当前会话")+"」？"):null,'
                'failed:result=>{if(!vc(result))fail(Id(jf(result),i)??"请稍后重试")}})'
                '.catch(err=>fail(Id(err,i)??"请稍后重试"));return}'
                'if(vt.current.has(t))return;vt.current.add(t);let a=ha(t,n.coSettlingKeys);')
    return FLAGS + 'import {archiveOne as localArchive} from "../plugins/archive-on-done/index.js";\n' + text


def transform(name, data):
    if name not in HASHES:
        return data
    if hashlib.sha256(data).hexdigest() != HASHES[name]:
        raise ValueError('Unrecognized official asset: ' + name)
    text = data.decode()
    if name == 'index.html':
        text = once(text, 'src="/assets/' + INDEX + '"', 'src="/plugins/start.js"')
    elif 'assets/main-' in name:
        text = sidebar(text)
    elif 'RightPanelTabs-' in name:
        text = workspace.titlebar(text, once)
    elif '_chat.usage-' in name:
        # Start on Limits. Switching to tokens/cost still uses the native tab state.
        text = FLAGS + once(text, '[t,n]=(0,Q.useState)(Le),i=r(F),',
                            '[t,n]=(0,Q.useState)(()=>localFlags.usage?{...Le(),metric:"limits"}:Le()),i=r(F),')
    elif 'usagePagePreferences-' in name:
        # UsageLimitsPooled -> Kt: reuse the native card's title and description slots.
        text = FLAGS + 'import {weeklyLabels as localWeekly} from "../plugins/usage-focus/index.js";\n' + once(
            text, 'pool:e,color:s,now:i,label:t?.label,description:t?.description}',
            'pool:e,color:s,now:i,label:t?.label,description:t?.description,'
            '...(localFlags.usage?localWeekly(e,i):{})}')
    elif 'ChatView-' in name:
        text = workspace.chat(chat(text), once)
    elif 'FilePreviewPanel-' in name:
        text = workspace.file_panel(text, once)
    elif 'ReadOnlySourcePreview-' in name:
        text = workspace.readonly(text, once)
    elif 'ChatMarkdown-' in name:
        # ChatMarkdown.fileLinkChip: only the normal panel action. Keep T3's
        # workspace lookup (k), local-exec guard (l) and shell command (S).
        text = ('import {openCodeOrPreview as localOpenCode} from "../plugins/vscode-links/index.js";\n'
                'import {previewAt as myPreviewAt} from "../plugins/workspace/launcher.js";\n'
                'const localCanOperate=id=>y(id,"orchestration:operate");\n') + once(
            text, 'onOpenInPanel:(e,t)=>b(w,e,t),',
            'onOpenInPanel:(path,dir)=>localOpenCode({file:w,isDirectory:dir,isMedia:N,'
            'isLocal:n,canUseShell:l,editors:i,environmentId:t,resolveHostPath:k,'
            'canOperate:localCanOperate,openInEditor:S,interrupted:Pt,preview:()=>myPreviewAt(c,a,w,path,dir,b)}),')
    elif 'PierreEntryIcon-' in name:
        # rightPanelStore.selectThreadPanelOpen, shared by canvas, header and card.
        text = 'import {visibility as localVisibility} from "../plugins/quiet-details/index.js";\n' + once(
            text, 'function Jie(e,t,n){let r=qie(e,t);return n===`inline`?r.inlineOpen:r.popoverOpen}',
            'function Jie(e,t,n){let r=qie(e,t);return localVisibility(t,n,n===`inline`?r.inlineOpen:r.popoverOpen)}')
    elif 'appearance-' in name:
        # AppearanceSettingsPanel. Use native SettingsRow and Select components.
        text = 'import {PluginSettings as LocalSettings} from "../plugins/options.js";\n' + text
        text = 'import {DetailsSettings as LocalDetails} from "../plugins/quiet-details/index.js";\nconst localReact=()=>Z;\n' + once(
            text, 'children:[ae,me,xe,Ve,ot,st,ct,Et,Rt,',
            'children:[ae,me,xe,Ve,ot,st,(0,$.jsx)(LocalDetails,{react:localReact(),row:Xt,'
            'select:Qt,trigger:Zt,value:nn,popup:tn,item:$t}),(0,$.jsx)(LocalSettings,{react:localReact(),row:Xt,toggle:Ft}),ct,Et,Rt,')
    return text.encode()
