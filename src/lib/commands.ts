/**
 * Slash commands (type "/" in the message box) and quick actions under answers.
 * A command fills the message box with a ready-made instruction; the user adds
 * their code or details and sends it.
 */

export type Category = 'general' | 'abap-simple' | 'abap-complex';

export interface SlashCommand {
    cmd:         string;
    label:       string;
    description: string;
    /** Text put into the message box. */
    template:    string;
    category:    Category;
}

export const SLASH_COMMANDS: SlashCommand[] = [
    {
        cmd: '/impact', label: 'Impact analysis', category: 'abap-simple',
        description: 'Where-used list of an object on your system and what a change could break',
        template: 'Run a where-used list on the connected system and tell me what could break if I change @',
    },
    {
        cmd: '/dump', label: 'Analyse my latest short dump', category: 'abap-simple',
        description: 'Reads ST22 on your system, explains the cause and proposes a fix',
        template: 'Read my most recent short dumps on the connected system, take the latest one, explain the cause and propose a fix.',
    },
    {
        cmd: '/explain', label: 'Explain code', category: 'abap-simple',
        description: 'Paste code or name an object with @. What it does, what it reads, what could go wrong',
        template: 'Explain this ABAP code step by step: what it does, which data it reads and changes, and anything risky.\n\n',
    },
    {
        cmd: '/review', label: 'Clean-core review', category: 'abap-simple',
        description: 'Paste code or name an object with @. Unreleased APIs, successors, corrected version',
        template: 'Review this code for ABAP Cloud / clean-core readiness. List every unreleased API with its released successor, obsolete syntax and performance problems, then give the corrected version.\n\n',
    },
    {
        cmd: '/test', label: 'Write unit tests', category: 'abap-simple',
        description: 'ABAP Unit test class with test doubles for database access',
        template: 'Write ABAP Unit tests for this code: a local test class FOR TESTING, test doubles for database access (CL_OSQL_TEST_ENVIRONMENT or CDS test environment), and one test method per behaviour.\n\n',
    },
    {
        cmd: '/optimize', label: 'Optimize performance', category: 'abap-simple',
        description: 'Faster ABAP SQL and internal-table handling, with each change explained',
        template: 'Optimize this ABAP code for performance (ABAP SQL, internal tables, buffering) and explain each change.\n\n',
    },
    {
        cmd: '/document', label: 'Document code', category: 'abap-simple',
        description: 'ABAP Doc comments and a short technical description',
        template: 'Add ABAP Doc comments to this code and write a short technical description of it.\n\n',
    },
    {
        cmd: '/migrate', label: 'Migrate to ABAP Cloud', category: 'abap-complex',
        description: 'Rewrite classic ABAP with released APIs only',
        template: 'Migrate this classic ABAP code to ABAP Cloud, using only released APIs. Keep the behaviour the same and list what changed.\n\n',
    },
    {
        cmd: '/rap', label: 'Generate a RAP business object', category: 'abap-complex',
        description: 'CDS views, behaviour definition and implementation, service',
        template: 'Generate a managed RAP business object (root CDS view entity, projection, behaviour definition and implementation, service definition) for: ',
    },
];

export function matchCommands(input: string): SlashCommand[] {
    const q = input.trim().toLowerCase();
    if (!q.startsWith('/') || q.includes(' ') || q.includes('\n')) return [];
    return SLASH_COMMANDS.filter(c => c.cmd.startsWith(q) || c.label.toLowerCase().includes(q.slice(1)));
}

export interface QuickAction {
    label:  string;
    prompt: string;
}

/** Follow-ups offered under the latest answer that contains ABAP code. */
export const ABAP_QUICK_ACTIONS: QuickAction[] = [
    { label: 'Add unit tests',       prompt: 'Write ABAP Unit tests for the code in your last answer, with test doubles for database access.' },
    { label: 'Explain line by line', prompt: 'Explain the code in your last answer line by line.' },
    { label: 'Clean-core review',    prompt: 'Review the code in your last answer for clean-core readiness and list anything that could block an upgrade.' },
    { label: 'Add error handling',   prompt: 'Add proper error handling (class-based exceptions, messages) to the code in your last answer.' },
];

/**
 * Put text into the active message box from anywhere (command palette, start screen).
 * ChatInput listens for this event.
 */
export const INSERT_EVENT = 'workbench:insert';
export function insertIntoComposer(text: string, category?: Category) {
    window.dispatchEvent(new CustomEvent(INSERT_EVENT, { detail: { text, category } }));
}

export const PALETTE_EVENT = 'workbench:palette';
export const openCommandPalette = () => window.dispatchEvent(new CustomEvent(PALETTE_EVENT));

/** Global dialogs (mounted once in Index) that can be opened from anywhere. */
export const LEADERBOARD_EVENT = 'workbench:leaderboard';
export const LIBRARY_EVENT = 'workbench:library';
export const WIZARD_EVENT = 'workbench:wizard';
export const openLeaderboard = () => window.dispatchEvent(new CustomEvent(LEADERBOARD_EVENT));
export const openLibrary = () => window.dispatchEvent(new CustomEvent(LIBRARY_EVENT));
export const openSpecWizard = (spec?: string) => window.dispatchEvent(new CustomEvent(WIZARD_EVENT, { detail: { spec } }));
