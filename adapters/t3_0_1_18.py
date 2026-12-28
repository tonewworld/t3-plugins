"""T3 Code desktop v0.1.18 macOS arm64. Edit extracted *copies* only.

Each edit is tied to a file hash and a unique literal in that file. Variable names
below are private to this release. See the corresponding sources in apps/web/src.
"""
import hashlib

INDEX = 'index-DUCFexyl.js'
HASHES = {
    'index.html': 'c047243ae467487f317f0ece29a68db653b15a971bddfbff4054fcdeacb694e1',
    'assets/' + INDEX: 'c4347e72bfb98d923486126ad696a90f92faf6cde95e14d4ba8d1d98efe67753',
    'assets/ChatView-C7QGXF8Z.js': '18134442ae2fe7a85bb198f8ea551ef8c585855c4947f87388fe001a596a278a',
    'assets/ownerWindow-yERPV0Qm.js': '2dc565745bb7a56081108171026219d25a3dc8f2b698c6c0de3675c5f287744a',
    'assets/PierreEntryIcon-DWjsIoyw.js': '7280dd558f3f53bfb7db113e6c8d9a465fa72607ea9eb56f34453215206a4032',
    'assets/_chat.settings.appearance-BL3k4r88.js': 'e0a3a3dbd3006391f6afb7f89fe47625ca6825d42abad9d7ef1cb92bd8b54a64',
}


def once(text, old, new):
    if text.count(old) != 1:
        raise ValueError('T3 integration point changed: ' + old[:65])
    return text.replace(old, new)


def chat(text):
    imports = """
import { AutoPicker as LocalAutoPicker } from "../plugins/auto-reasoning/index.js";
import * as localAuto from "../plugins/auto-reasoning/router.js";
import * as localQuiet from "../plugins/quiet-details/index.js";
"""
    # ChatComposer -> ComposerControlsBar. S is the stable prompt history reader.
    text = once(text, '(Cd=(0,$.jsx)(xq,{environmentId:a,workspaceCwd:ge,',
                '(Cd=(0,$.jsx)(xq,{localHistory:S,environmentId:a,workspaceCwd:ge,')
    # Count the button when T3 collapses secondary controls in narrow composers.
    text = once(text, 's=a>0?a+t:0,c=Array.from(e.querySelectorAll(`[data-resting-block]`))',
                'localButton=e.querySelector(`[data-t3-auto]`),'
                's=(a>0?a+t:0)+(localButton?GW(localButton)+t:0),'
                'c=Array.from(e.querySelectorAll(`[data-resting-block]`))')
    # Keep the original model picker, hooks and binding to the native draft store.
    text = once(text, 'let je=Ae,Me;return t[79]',
                'let je=(0,$.jsx)(LocalAutoPicker,{react:Z,picker:Ae,scope:Uu(i),'
                'controls:e,drafts:Pa,apply:ue}),Me;return t[79]')
    text = once(text, 'onPromptEdit:p}),pe=VK(q,e.effortDisplay',
                'onPromptEdit:p}),q=q&&{...q,localEffortPick:()=>localAuto.manual(Uu(i),j)},'
                'pe=VK(q,e.effortDisplay')
    text = once(text, 't&&(Pa.getState().setProviderModelOptions(P,g,t.modelOptions,',
                't&&(localAuto.keyboardPick(P,{instanceId:oe,model:m}),'
                'Pa.getState().setProviderModelOptions(P,g,t.modelOptions,')
    # useComposerSend. Decide once before the editor is cleared. Reuse the result
    # for both bootstrap and the normal startThreadTurn command. E = routeThreadKey.
    text = once(text, 'Cn=new Date().toISOString(),Tn=d_({provider:Nt,',
                'Cn=new Date().toISOString(),localSelection=localAuto.route({'
                'scope:E,selection:Lt,provider:Nt,models:Ft,text:un,'
                'ordinary:xt===null&&de!==`running`&&st===`auto`&&lt===`foreground`'
                '&&!_n&&!hn&&!at&&!ot&&!t.isEditing&&Xt===void 0&&!ht&&!n&&!r.length}),'
                'Tn=d_({provider:Nt,')
    text = once(text, 'Lt.options),Jn=null;', 'localSelection.options),Jn=null;')
    text = once(text, 'modelSelection:Lt,titleSeed:Gn,', 'modelSelection:localSelection,titleSeed:Gn,')

    # ChatView. Remove both header placements, the layout input and the details host.
    text = once(text, 'Pf=m?null:Ji,Ff;', 'localHidden=localQuiet.useHidden(Z,r1),Pf=m||localHidden?null:Ji,Ff;')
    text = once(text, 'u0=!Ja,d0;', 'u0=!Ja&&!localHidden,d0;')
    text = once(text, 'let h0=p0,g0=!ya,', 'let h0=localHidden?null:p0,g0=!ya,')
    text = once(text, '(0,$.jsx)(KL,{anchor:Gn,handle:Ya,',
                '(0,$.jsx)(localQuiet.DetailsHost,{host:KL,react:Z,anchor:Gn,handle:Ya,')
    # useRightPanelActions and the popover -> inline transfer in ThreadDetailsCard.
    text = once(text, 'function mw(e,t,n){return()=>{if(!e)return;',
                'function mw(e,t,n){return()=>{if(!e||localQuiet.mode()===`hidden`)return;')
    text = once(text, 'r.toggleThreadPanel(e,t)}}function hw',
                '(t===`inline`&&localQuiet.setInline(e,!n_(r.threadPanelVisibilityByThreadKey,e,t),r1))'
                '||r.toggleThreadPanel(e,t)}}function hw')
    text = once(text, 'r.setThreadPanelOpen(n,`inline`,!0)',
                'localQuiet.setInline(n,true,r1)||r.setThreadPanelOpen(n,`inline`,!0)')
    return imports + text


def transform(name, data):
    if name not in HASHES:
        return data
    if hashlib.sha256(data).hexdigest() != HASHES[name]:
        raise ValueError('Unrecognized official asset: ' + name)
    text = data.decode()
    if name == 'index.html':
        text = once(text, 'src="/assets/' + INDEX + '"', 'src="/plugins/start.js"')
    elif 'ChatView-' in name:
        text = chat(text)
    elif 'ownerWindow-' in name:
        # TraitsPicker.useTraitsSelection. Only explicit effort picks opt out.
        text = once(text, 'w=t8n(x,s,y),t[38]', 'w=t8n(x,s,y,c.localEffortPick),t[38]')
        text = once(text, 'function t8n(e,t,n){return(r,i)=>{let a=ahn(e,r,``,i);a&&(',
                    'function t8n(e,t,n,pick){return(r,i)=>{let a=ahn(e,r,``,i);a&&('
                    'r.id===`reasoningEffort`&&pick?.(),')
    elif 'PierreEntryIcon-' in name:
        # rightPanelStore.selectThreadPanelOpen, shared by canvas, header and card.
        text = 'import {visibility as localVisibility} from "../plugins/quiet-details/index.js";\n' + once(
            text, 'function Jie(e,t,n){let r=qie(e,t);return n===`inline`?r.inlineOpen:r.popoverOpen}',
            'function Jie(e,t,n){let r=qie(e,t);return localVisibility(t,n,n===`inline`?r.inlineOpen:r.popoverOpen)}')
    elif 'appearance-' in name:
        # AppearanceSettingsPanel. Use native SettingsRow and Select components.
        text = 'import {DetailsSettings as LocalDetails} from "../plugins/quiet-details/index.js";\nconst localReact=()=>Z;\n' + once(
            text, 'children:[ae,me,xe,Ve,ot,st,ct,Et,Rt,',
            'children:[ae,me,xe,Ve,ot,st,(0,$.jsx)(LocalDetails,{react:localReact(),row:Xt,'
            'select:Qt,trigger:Zt,value:nn,popup:tn,item:$t}),ct,Et,Rt,')
    return text.encode()
