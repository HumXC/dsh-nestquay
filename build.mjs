import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { resolveDshRoot } from './scripts/dsh-root.mjs';
const require = createRequire(import.meta.url);
const ts = require('typescript');
const upstream = resolveDshRoot();
const packageRoot = resolve(upstream, 'node_modules/@deepseek-ai/dsh-client-ui-workspace');
const manifest = JSON.parse(await readFile(resolve(packageRoot, 'package.json'), 'utf8'));
if (manifest.version !== '0.2.2-rc.5') throw new Error(`Nestquay workspace adapter needs review for ${manifest.version}`);
let body = await readFile(resolve(packageRoot, 'lib/client.js'), 'utf8');
function patch(from, to) {
    if (body.split(from).length !== 2) throw new Error(`Upstream adapter anchor changed: ${from.slice(0, 90)}`);
    body = body.replace(from, () => to);
}
patch('window.__ModuleLoader__.load({id:`@deepseek-ai/dsh-client-ui-workspace`,factory:require=>{', '');
patch('return module.exports}});', 'return WorkspaceBrowser;');
patch('//# sourceMappingURL=client.js.map', '');

const title = 'groupBy===`flat`?t(`section.sessions`):t(`section.workspaces`)';
patch('const home=useHostInfo(', 'const bridge=react.useContext(BridgeContext);const home=useHostInfo(');
patch('children:' + title, 'children:react_jsx_runtime.jsx(bridge.Heading,{title:' + title + '})');

// Build the display projection after ordering: the native store persists order
// and expansion for all accounts, including workspaces outside this group.
patch('const activeSessionOrders=', `
    const display = react.useMemo(() => bridge.showUngrouped ? {
        list, workspaces: orderedWorkspaces, flat: orderedFlatSessionIds, ungrouped: orderedUngroupedSessionIds,
    } : {
        list: { ...list, ids: list.ids.filter(bridge.sessionVisible) },
        workspaces: orderedWorkspaces.filter(bridge.workspaceVisible),
        flat: orderedFlatSessionIds.filter(bridge.sessionVisible), ungrouped: [],
    }, [bridge, list, orderedWorkspaces, orderedFlatSessionIds, orderedUngroupedSessionIds]);
    const activeSessionOrders=`);
patch('list,sessionIds:orderedFlatSessionIds,', 'list:display.list,sessionIds:display.flat,');
patch('usePanelInfo,list,shortcuts,', 'usePanelInfo,list:display.list,shortcuts,');
patch('workspaces:orderedWorkspaces,ungroupedSessionIds:orderedUngroupedSessionIds,',
    'workspaces:display.workspaces,ungroupedSessionIds:display.ungrouped,');

// Apply membership before the native search merges and limits local/remote hits.
patch('const results=(0,react.useMemo)(()=>deriveSearchResults(list,workspaces,query,archivedSessionIds,archivedFilter,statuses,currentRemote,resultLimit),[list,', `
    const bridge = react.useContext(BridgeContext);
    const results = react.useMemo(() => {
        const sources = bridge.searchSources(list, currentRemote);
        return deriveSearchResults(sources.list, workspaces, query, archivedSessionIds, archivedFilter, statuses, sources.remote, resultLimit);
    }, [bridge, list,`);
const emojiFont = await readFile(new URL('./assets/Twemoji.Mozilla.woff2', import.meta.url));
if (emojiFont.subarray(0, 4).toString() !== 'wOF2' || createHash('sha256').update(emojiFont).digest('hex') !== 'de10ef1cca0407b83048536b9e27294099df00bf8deb6e429f30aae6011629c4') throw new Error('Bundled Twemoji font integrity check failed');
let client = await readFile(new URL('./src/client.tsx', import.meta.url), 'utf8');
if (client.split('__NESTQUAY_EMOJI_FONT_URL__').length !== 2) throw new Error('Emoji font build anchor changed');
client = client.replace('__NESTQUAY_EMOJI_FONT_URL__', `data:font/woff2;base64,${emojiFont.toString('base64')}`);
const compiled = ts.transpileModule(client, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: false } }).outputText;
await mkdir(new URL('./lib/', import.meta.url), { recursive: true });
await writeFile(new URL('./lib/client.js', import.meta.url), `// Nestquay adapter: official workspace UI ${manifest.version}; upstream MIT license.\nwindow.__ModuleLoader__.load({id:'dsh-nestquay',factory(require){\nconst module={exports:{}};const exports=module.exports;\nfunction makeWorkspaceBrowser(BridgeContext){\n${body}\n}\n${compiled}\nreturn module.exports;\n}});\n`);
for (const file of ['model.ts', 'index.ts', 'host.ts']) {
    try {
        const source = await readFile(new URL(`./src/${file}`, import.meta.url), 'utf8');
        const output = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText.replace(/from '\.\/(model|index)\.ts'/g, "from './$1.js'");
        await writeFile(new URL(`./lib/${file.replace('.ts', '.js')}`, import.meta.url), output);
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
}
console.log('Built Nestquay and version-checked official workspace adapter.');
