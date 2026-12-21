export type ModelId = 'claude' | 'gpt4o';

export interface ModelInfo {
    id:          ModelId;
    name:        string;
    provider:    string;
    colorClass:  string;
    borderClass: string;
}

export const MODELS: Record<ModelId, ModelInfo> = {
    claude: {
        id:          'claude',
        name:        'Claude',
        provider:    'Anthropic',
        colorClass:  'text-model-claude',
        borderClass: 'model-card-claude',
    },
    gpt4o: {
        id:          'gpt4o',
        name:        'GPT',
        provider:    'OpenAI',
        colorClass:  'text-model-gpt',
        borderClass: 'model-card-gpt',
    },
};

/** One entry of the live progress trail (a tool call or a verification stage). */
export interface StreamStep {
    id:      string;
    label:   string;
    state:   'running' | 'done' | 'error';
    detail?: string;
}

export interface ModelResponse {
    modelId: ModelId;
    /** Progress trail while the answer was produced. */
    steps?: StreamStep[];
    content: string;
    latency: number;
    error?:  string;
    /** Still receiving text — the answer can't be accepted yet. */
    streaming?: boolean;
}

export interface ChatMessage {
    ID?:       string;
    role:      'user' | 'assistant';
    content:   string;
    modelId?:  ModelId;
    createdAt?: string;
    /** Legacy field — use createdAt where possible */
    timestamp: any;
    /** Progress trail (only for answers produced in this browser session). */
    steps?:    StreamStep[];
}

export interface ChatSession {
    ID:            string;
    title:         string;
    selectedModel: ModelId;
    messages:      ChatMessage[];
    createdAt?:    string;
}

export type AppState = 'input' | 'comparison' | 'active-chat';


// ── Attachments ───────────────────────────────────────────────────────────────
export type AttachmentKind = 'pdf' | 'docx' | 'xlsx' | 'csv' | 'image';

export interface SpreadsheetSheetMeta {
    name:      string;
    /** Data rows read (the header row is not counted). */
    rows:      number;
    columns:   number;
    truncated: boolean;
}

/** What the backend learned while extracting text from an uploaded file. */
export interface UploadMeta {
    kind:          AttachmentKind;
    /** Length of the extracted text sent to the model. */
    chars:         number;
    /** True when the file was larger than what the backend will read. */
    truncated:     boolean;
    pages?:        number;
    sheets?:       SpreadsheetSheetMeta[];
    hiddenSheets?: number;
    /** Spreadsheets: every row is stored server-side and queried by the AI with exact tools. */
    dataset?:      DatasetMeta;
    /** Images: stored server-side, sent to the model as vision input. */
    image?:        { id: string; mimeType: string };
}

export interface DatasetMeta {
    id:             string;
    rows:           number;
    columns:        number;
    /** true = small enough that the full data is also in the prompt; false = profile + sample only. */
    inline:         boolean;
    expiresInDays?: number;
}

export interface PiiFinding {
    type:  string;
    value: string;
}

/** A PII finding plus the user's decision: keep = let the AI see it, otherwise it is redacted. */
export interface PiiItem extends PiiFinding {
    keep: boolean;
}

export interface UploadResult {
    text:         string;
    piiList:      PiiFinding[];
    /** Findings beyond the review list that the server already redacted. */
    piiOverflow?: number;
    meta?:        UploadMeta;
}

/** One file attached to the chat input (several can be attached at once). */
export interface Attachment {
    /** Client-side id for React keys / removal. */
    key:         string;
    file:        File;
    result:      UploadResult | null;
    isUploading: boolean;
    /** Object URL for image thumbnails. */
    previewUrl?: string;
}

export interface SendOptions {
    webSearch?: boolean;
}

export interface ChatSearchResult {
    sessionId: string;
    title:     string;
    snippet:   string | null;
    role:      'user' | 'assistant' | null;
    messageId: string | null;
    createdAt: string;
}
