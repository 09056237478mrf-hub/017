import { Context, Telegraf } from 'telegraf';
export declare class MessageHandler {
    private bot;
    constructor(bot: Telegraf);
    /**
     * Forwards raw proxies to the dedicated proxy storage channel
     */
    private forwardProxiesToStorageChannel;
    /**
     * Normalizes channel identifier for comparison
     * Safely handles undefined, null, or empty values
     */
    private normalizeChannelId;
    /**
     * Checks if a channel matches the given identifier
     * Safely handles undefined or empty channel IDs
     */
    private isChannelMatch;
    /**
     * Main handler for incoming channel posts
     * Implements dual-channel architecture:
     * - Channel A (proxy_feeder_channel): Extracts ONLY proxies, ignores all other content
     * - Channel B (content_feeder_channel): Processes movie/series posts with rigorous cleaning
     */
    handleChannelPost(ctx: Context): Promise<void>;
    /**
     * Handles messages from Channel A (Proxy-Only Injection Source)
     * Extracts ONLY proxy links, ignores everything else
     */
    private handleProxyFeederChannel;
    /**
     * Handles messages from Channel B (Human Admin Content Source)
     * Processes movie/series posts with rigorous text cleaning
     */
    private handleContentFeederChannel;
    /**
     * Handles media posts (photo/video)
     */
    private handleMediaPost;
    /**
     * Handles text-only posts
     */
    private handleTextPost;
    /**
     * Sends a media post to target channel with professional formatting
     */
    private sendMediaPost;
    /**
     * Sends a text post to target channel with professional formatting
     */
    private sendTextPost;
}
//# sourceMappingURL=messageHandler.d.ts.map