export type { EmailAdapter } from './EmailAdapter.js';
export type {
	ChatSurfaceAdapter,
	ChatSurfaceConnectAction,
	ChatSurfaceEvent,
	ChatSurfaceEventSink,
	ChatSurfaceIncomingMessage,
	ChatSurfaceRequestContext,
} from './ChatSurfaceAdapter.js';
export type {
	CompletionAdapter,
	CompletionAdapterLangChainAgentPurpose,
	CompletionAdapterLangChainAgentSpec,
	CompletionReasoningEffort,
	LangChainAgentCompletionAdapter,
	CompletionRequest,
	CompletionStreamEvent,
	CompletionTool,
} from './CompletionAdapter.js';
export type { ImageGenerationAdapter } from './ImageGenerationAdapter.js';
export type { KeyValueAdapter } from './KeyValueAdapter.js';
export type { ImageVisionAdapter } from './ImageVisionAdapter.js';
export type { OAuth2Adapter, OAuth2UserInfo } from './OAuth2Adapter.js';
export type { StorageAdapter } from './StorageAdapter.js';
export type { CaptchaAdapter } from './CaptchaAdapter.js';
export type {
	AudioAdapter,
	SpeechToTextAdapter,
	SpeechToTextInput,
	SpeechToTextResult,
	TextToSpeechAdapter,
	TextToSpeechInput,
	TextToSpeechResult,
	TextToSpeechStreamInput,
	TextToSpeechStreamResult,
	TtsAudioFormat,
	TtsStreamFormat,
} from './AudioAdapter.js';
