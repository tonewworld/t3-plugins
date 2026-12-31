"""Explicit, fingerprinted bridges to T3's existing file tab, draft and diff primitives."""
HASHES = {
    'assets/RightPanelTabs-uh5EIi29.js': '2fc03619055327b73e1dd030dcc6f9b201c4f74ec31e21ae2c84214f24b0bddf',
    'assets/FilePreviewPanel-DbRTZirl.js': '21179a44adeeaa649739539e0fce4552235a112ce4ab939505636d49b29c7ccf',
    'assets/ReadOnlySourcePreview-B01ZdqSt.js': '01bbfb997acdf74dd9227cca0318f4ecb75795006a291624d34a34ef0ee8a56a',
    'assets/StyledDiffCodeView-CCTuMbGQ.js': '70c710877f6f331606ece318673a5e3c9e793ba4d6997228094e44a529fdc1b3',
}


def titlebar(text, once):
    # Vt positions the whole control group. A sibling rendered outside it
    # participates in the chat layout and can end up at the opposite edge.
    text = 'import {useReviewTabs as myReviewTabs} from "../plugins/workspace/tabs.js";\n' + text
    text = once(text, '{ref:o,...s}=e,f=u(),h=c(),g=s.surfaces.find(',
                '{ref:o,...s}=e,myPins=myReviewTabs($,s),f=u(),h=c(),g=s.surfaces.find(')
    text = once(text, 'children:[Ct,wt]}),r[109]=Ct', 'children:[Ct,myPins,wt]}),r[109]=Ct')
    text = once(text, 'active:m.id===e.activeSurfaceId,selected:n.includes(m.id)',
                'active:!e.myReviewSelected&&m.id===e.activeSurfaceId,selected:n.includes(m.id)')
    return once(text, 't[21]=p):p=t[21],p}function Ht(e){',
                't[21]=p):p=t[21],e.myWorkspaceButton?$.cloneElement(p,null,e.myWorkspaceButton,d,f):p}function Ht(e){')


def chat(text, once):
    text = 'import {launcher as myLauncher} from "../plugins/workspace/launcher.js";\n' + text
    # Insert before the native maximize button. The launch descriptor uses
    # the same thread context even when there are zero right-panel surfaces.
    text = once(text, 'let v0=_0,y0;',
                'let myWorkspaceButton=myLauncher(Z,r1,m||g?null:Ji,gd),'
                'v0=myWorkspaceButton?Z.cloneElement(_0,{myWorkspaceButton}):_0,y0;')
    text = once(text, 'children:[(0,$.jsx)(uee,{maximized:Ga,onToggle:Xm,shortcutLabel:l0}),f0]',
                'children:[myWorkspaceButton,(0,$.jsx)(uee,{maximized:Ga,onToggle:Xm,shortcutLabel:l0}),f0]')
    text = once(text, 'surfaces:Ba,selectionScope:Xi,environmentId:Ji.environmentId,',
                'surfaces:Ba,myReview:{ref:Ji,cwd:gd,panels:r1},selectionScope:Xi,environmentId:Ji.environmentId,')
    # Only the shared files surface gets the workspace. Dialogs, attachments and
    # standalone document windows keep their original behaviour.
    text = once(text, 'keptDocumentPaths:e.keptDocumentPaths,revealLine:m,',
                'keptDocumentPaths:e.keptDocumentPaths,myGuard:myWorkspaceGuard,'
                'myPending:r.pendingSurfaceIds,revealLine:m,')
    # Read the native atom registry again at the moment of confirmation.
    return text + r"""
function myWorkspaceGuard(props) {
  const env = props.environmentId;
  const permission = key => K(env,key);
  const result = { threadKey:Uu(props.threadRef), read:permission("filesystem:read"), write:permission("source-control:write"),
    model:permission("orchestration:operate"), busy:true,
    pending:!!props.selectedFilePending || !!props.myPending?.size };
  if (props.projectId) {
    const rows = _l.get(q_.threadShellsForProjectRefsAtom([td(env,props.projectId)]));
    result.busy = rows.some(row => (!row.worktreePath || row.worktreePath===props.cwd) &&
      (row.runtime?.activeRunId || ["running","connecting"].includes(row.runtime?.status) ||
       ["running","queued"].includes(row.latestRun?.status) || row.runningSubagentCount>0));
  }
  return result;
}
"""


def file_panel(text, once):
    imports = """
import * as myT3 from "../plugins/workspace/index.js";
import {n as MyStyledView} from "./StyledDiffCodeView-CCTuMbGQ.js";
import {US as myParseDiff,VS as useMyTheme,ov as myHighlighter} from "./PierreEntryIcon-DWjsIoyw.js";
import {$ as useMyAppearance} from "./ownerWindow-yERPV0Qm.js";
"""
    # Preserve the permission itself, including the genuine access warning. Use
    # the existing read-only view until explicitly entering T3's autosaving editor.
    text = once(text, 'ut=P(o,de),q=or(o,s,z,',
                'myCanEdit=P(o,de),ut=myCanEdit&&!e.myReadOnly,q=or(o,s,z,')
    # Native line decorations are recreated by the virtualizer on every paint.
    text = once(text, 'function Ds(e,t){let n=e.shadowRoot??e;',
                'function Ds(e,t){t=myT3.revealLine(e,t,Ir);let n=e.shadowRoot??e;')
    text = once(text, 'Vr=z&&!p&&!et&&!ut&&!ot.isPending?',
                'Vr=z&&!p&&!et&&!myCanEdit&&!ot.isPending?')
    text = once(text, 'let sr=he(ar),cr=Xc,',
                'myT3.useSource(Z,e.myController,z,Ln&&lt&&!et&&!q.data?.truncated?q.data?.contents:null,'
                'myCanEdit&&!q.data?.readOnly,tr,er);let sr=he(ar),cr=Xc,')
    # Take the actual selection before T3 clears its range. All actions still
    # land in the current, unsent composer draft through addReviewComment.
    text = once(text, 'ce=qc(V,b),', 'ce=qc(V,b,e.myController),')
    text = once(text, 'function qc(e,t){return(n,r)=>{e(t,G({id:Hr(),filePath:n,',
                'function qc(e,t,ctrl){return(n,r)=>{if(ctrl?.quote(n,r))return;e(t,G({id:Hr(),filePath:n,')
    text = once(text, 'e(t,G({id:Hr(),filePath:n,startLine:s,endLine:c,text:``,contents:r()})),i.current',
                'myT3.editorQuote(a.current,i.current,n,o,r)||e(t,G({id:Hr(),filePath:n,startLine:s,endLine:c,text:``,contents:r()})),i.current')
    text = once(text, 'xc as default}', 'MyT3FileTab as default}')
    return imports + text + """
function useMyColors(){
  const {resolvedTheme:appearance}=useMyAppearance();
  return {themeType:appearance,theme:useMyTheme(appearance),preferredHighlighter:myHighlighter};
}
function myNativeQuote(target,fields) {
  const comment=G({...fields,id:Hr()});
  if (fields.excerpt!=null) comment.diff=fields.excerpt;
  if (fields.versioned) {
    comment.sectionId="workspace-diff:"+comment.id;
    comment.sectionTitle=fields.versioned;
  }
  Se.getState().addReviewComment(target,comment);
  return comment.id;
}
function MyT3FileTab(props) {
  return myT3.render(Z,props,xc,{panels:Ct,quote:myNativeQuote,Styled:MyStyledView,
    parse:myParseDiff,useColors:useMyColors,relative:En});
}
"""


def readonly(text, once):
    return once(text, 'e({...i,contents:t}),n.clear(),',
                'e({...i,contents:t,myExcerpt:n.copy(r?.querySelector("diffs-container")?.shadowRoot,h(t))??(r?.ownerDocument.getSelection()?.toString()||undefined)}),n.clear(),')


def local_parser(root):
    """Compile just the dependency-free Lua scanner for offline, in-buffer results."""
    src = root / "service" / "pinpoint"
    lua = (src / "lua.js").read_text()
    nav = (src / "navigation.js").read_text()
    docs = (src / "documentation.js").read_text()
    return (lua[lua.index("function codeOnly("):lua.index("function blockDepth(")] +
            nav[nav.index("const keywords"):nav.index("module.exports")] +
            docs[docs.index("const truncate"):docs.index("function hoverText(")] +
            "\nexport { navigation, sameDocumentDefinition, documentation };\n")
