// @modelcontextprotocol/server/ext/live
//
// Server side of the third-party live sessions extension (io.github.yophon/live), experimental.
// Draft specification: https://github.com/yophon/mcp-ext-live/blob/main/specification/draft/live.md

export { chooseLiveTransports, grantLiveTracks, liveClientSettings, LiveExtension } from './extension';
export type {
    LiveBackend,
    LiveClientSettings,
    LiveDirection,
    LiveExtensionOptions,
    LiveRequest,
    LiveSessionSpec,
    LiveTarget,
    LiveToolConfig,
    LiveTrack,
    LiveTrackCapability,
    LiveTrackKind,
    LiveTrackRequest,
    LiveTransportOffer
} from './types';
export { LIVE_EXTENSION_ID } from './types';
