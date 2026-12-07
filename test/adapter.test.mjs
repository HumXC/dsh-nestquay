import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const ts = createRequire(new URL('../package.json', import.meta.url))('typescript');
const code = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8');
const parsed = ts.createSourceFile('client.js', code, ts.ScriptTarget.Latest, true);
function nativeFunction(name) {
    let found;
    function visit(node) {
        if (ts.isFunctionDeclaration(node) && node.name?.text === name) found = node.getText(parsed);
        ts.forEachChild(node, visit);
    }
    visit(parsed);
    assert.ok(found, `Missing native function ${name}`);
    return found;
}
const fixtureScript = new vm.Script([
    nativeFunction('membership'), nativeFunction('groupVisibility'), nativeFunction('filterSearchSources'),
    nativeFunction('makeWorkspaceBrowser'), 'makeWorkspaceBrowser({})',
].join('\n'));

const workspaces = [
    ['parent', '/repo'], ['outside', '/repo/tools'], ['child', '/repo/tools/cli'],
].map(([workspaceId, path]) => ({ workspaceId, path, title: workspaceId, createdAt: '2026-01-01', sessionIds: [workspaceId] }));
const list = {
    ids: ['outside', 'free', 'parent', 'child'], projectionsBySession: {}, phase: 'ready',
    byId: Object.fromEntries(['outside', 'free', 'parent', 'child'].map((id, index) => [id, {
        id, title: id === 'child' ? 'command line' : 'match ' + id, updatedAt: 4 - index, retainedBy: {},
    }])),
};
const select = value => selector => selector(value);
const jsx = (type, props, key) => ({ type, props, key });

// Execute the built browser and its real list components. Hooks supply snapshots
// and JSX records the rendered rows, so these tests need neither a DOM nor timers.
function fixture({ groupBy = 'workspace', members = ['parent', 'child'], official = false, query = '' } = {}) {
    const view = { groupBy, orderBy: 'updated', archivedFilter: 'default', groupExpansion: {}, sessionOrderByAccount: {} };
    const context = {
        AbortController,
        require(name) {
            switch (name) {
                case 'react': return react;
                case 'react/jsx-runtime': return { jsx, jsxs: jsx };
                case '@deepseek-ai/cordis': return { Service: class {} };
                case '@deepseek-ai/dsh-client-ui-primitives':
                case '@deepseek-ai/dsh-client-store': return {};
                default: throw new Error('Unexpected dependency ' + name);
            }
        },
    };
    const react = {
        useContext: () => bridge, useState: value => [value === '' ? query : value, () => {}],
        useMemo: fn => fn(), useCallback: fn => fn, useEffect() {}, useRef: current => ({ current }),
    };
    const Browser = fixtureScript.runInNewContext(context);
    const visibility = context.groupVisibility({ mode: official ? 'workspaces' : 'groups', activeGroupId: 'g',
        workspaceGroups: Object.fromEntries(members.map(id => [id, ['g']])),
    }, workspaces);
    const bridge = { ...visibility, Heading() {}, searchSources: (source, remote) => context.filterSearchSources(source, remote, visibility.sessionVisible) };
    const props = {
        wide: true, useStore: select(view), actions: { setGroupBy: mode => { view.groupBy = mode; } },
        useWorkspaces: select({ items: workspaces, phase: 'ready', state: 'ready', archivedSessionIds: [], pinnedSessionIds: [] }),
        useSessions: select(list), useSessionStatus: select(new Map()), usePanelInfo: select({ activePanelId: null }),
        useShortcuts: select([]), useWorkspaceShortcuts: select({ searchRequest: 0 }), useHostInfo: select({}),
        useDirectoryFlow: select(false), useWorkspaceActionRequest: select(null), useSectionScroller: () => ({}), t: key => key,
        searchResultLimit: 2,
    };
    return () => elements(Browser(props));
}

function elements(root) {
    if (Array.isArray(root)) return root.flatMap(elements);
    if (!root?.props) return [];
    return [root, ...elements(root.props.children)];
}
function component(nodes, name) {
    const node = nodes.find(item => item.type?.name === name);
    assert.ok(node, 'Missing rendered ' + name);
    return node;
}
function sections(render) {
    const tree = component(render(), 'SessionTree');
    assert.equal(tree.props.list.byId, list.byId, 'all status and lineage metadata is available');
    return elements(tree.type(tree.props)).filter(node => node.props.style?.['--dsh-workspace-indent'] !== undefined)
        .map(node => [node.key, node.props.style['--dsh-workspace-indent']]);
}

test('switching native list modes nests only group members beneath their nearest visible ancestor', () => {
    const render = fixture();
    assert.deepEqual(sections(render), [['parent', '0px'], ['child', '0px']]);
    const options = component(render(), 'ViewOptionsMenu');
    options.props.onGroupPick('workspace-tree');
    assert.deepEqual(sections(render), [['parent', '0px'], ['child', '12px']]);
    options.props.onGroupPick('flat');
    assert.deepEqual([...component(render(), 'FlatList').props.sessionIds], ['parent', 'child']);
    options.props.onGroupPick('workspace');
    assert.deepEqual(sections(render), [['parent', '0px'], ['child', '0px']]);
});

test('an empty group stays empty, a lone child is a root, and official view restores ungrouped sessions', () => {
    assert.deepEqual(sections(fixture({ groupBy: 'workspace-tree', members: [] })), []);
    assert.deepEqual(sections(fixture({ groupBy: 'workspace-tree', members: ['child'] })), [['child', '0px']]);
    assert.deepEqual(sections(fixture({ official: true })), [['parent', '0px'], ['outside', '0px'], ['child', '0px'], ['', '0px']]);
    const tree = component(fixture({ official: true })(), 'SessionTree');
    assert.deepEqual([...tree.props.ungroupedSessionIds], ['free']);
});

test('search projects local and content hits before the native result limit', () => {
    function results(options) {
        const node = component(fixture({ ...options, query: 'match' })(), 'SearchResults');
        const remote = { query: 'match', status: 'ready', hasMore: false,
            items: ['outside', 'free', 'child'].map(sessionId => ({ sessionId, snippet: 'content match' })) };
        const rows = elements(node.type({ ...node.props, remote }));
        return rows.filter(row => row.type?.name === 'SearchResultItem').map(row => row.props.result.id);
    }
    assert.deepEqual(results({}), ['parent', 'child']);
    assert.deepEqual(results({ members: [] }), []);
    assert.deepEqual(results({ official: true }), ['outside', 'free']);
});
