"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MessageHandler = void 0;
const configService_1 = __importDefault(require("../services/configService"));
const proxyService_1 = __importDefault(require("../services/proxyService"));
const postService_1 = __importDefault(require("../services/postService"));
const proxyProcessor_1 = require("../utils/proxyProcessor");
class MessageHandler {
    constructor(bot) {
        this.bot = bot;
    }
    /**
     * Forwards raw proxies to the dedicated proxy storage channel
     */
    async forwardProxiesToStorageChannel(proxies, storageChannelId) {
        if (!proxies || proxies.length === 0 || !storageChannelId)
            return;
        try {
            const proxyMessage = proxies.join('\n\n');
            await this.bot.telegram.sendMessage(storageChannelId, proxyMessage, {
                link_preview_options: { is_disabled: true }
            });
            console.log(`✅ Forwarded ${proxies.length} proxies to storage channel: ${storageChannelId}`);
        }
        catch (error) {
            console.error('Error forwarding proxies to storage channel:', error);
        }
    }
    /**
     * Normalizes channel identifier for comparison
     * Safely handles undefined, null, or empty values
     */
    normalizeChannelId(channelId) {
        if (!channelId)
            return '';
        return channelId.toString().trim().replace(/^@/, '').toLowerCase();
    }
    /**
     * Checks if a channel matches the given identifier
     * Safely handles undefined or empty channel IDs
     */
    isChannelMatch(messageChannel, configChannel) {
        if (!configChannel)
            return false;
        const normalizedMessage = this.normalizeChannelId(messageChannel);
        const normalizedConfig = this.normalizeChannelId(configChannel);
        return normalizedMessage === normalizedConfig && normalizedMessage !== '';
    }
    /**
     * Main handler for incoming channel posts
     * Implements dual-channel architecture:
     * - Channel A (proxy_feeder_channel): Extracts ONLY proxies, ignores all other content
     * - Channel B (content_feeder_channel): Processes movie/series posts with rigorous cleaning
     */
    async handleChannelPost(ctx) {
        try {
            const message = ctx.channelPost;
            if (!message)
                return;
            const config = await configService_1.default.getConfig();
            const sourceChannel = ('username' in message.chat && message.chat.username)
                ? message.chat.username
                : message.chat.id.toString();
            console.log(`📨 New message from channel: ${sourceChannel}`);
            // Extract text content and entities
            let text = '';
            let entities = [];
            if ('text' in message) {
                text = message.text;
                entities = message.entities || [];
            }
            else if ('caption' in message) {
                text = message.caption || '';
                entities = message.caption_entities || [];
            }
            // Validate configuration
            if (!config.proxy_feeder_channel && !config.content_feeder_channel && (!config.source_channels || config.source_channels.length === 0)) {
                console.warn(`⚠️ No channels configured in dashboard. Please configure proxy_feeder_channel and content_feeder_channel.`);
                return;
            }
            // ==============================================================
            // CHANNEL A: PROXY-ONLY INJECTION SOURCE (Proxy Pool Feeder)
            // ==============================================================
            if (config.proxy_feeder_channel && this.isChannelMatch(sourceChannel, config.proxy_feeder_channel)) {
                console.log(`🔗 CHANNEL A (Proxy Feeder): Processing proxy-only message`);
                await this.handleProxyFeederChannel(text, entities, config);
                return;
            }
            // ==============================================================
            // CHANNEL B: HUMAN ADMIN CONTENT SOURCE (Movie/Series Feeder)
            // ==============================================================
            if (config.content_feeder_channel && this.isChannelMatch(sourceChannel, config.content_feeder_channel)) {
                console.log(`🎬 CHANNEL B (Content Feeder): Processing movie/series post`);
                await this.handleContentFeederChannel(message, text, entities, sourceChannel, config);
                return;
            }
            // ==============================================================
            // LEGACY: Old source_channels array support (backward compatibility)
            // ==============================================================
            const isLegacySource = config.source_channels?.some(channel => this.isChannelMatch(sourceChannel, channel));
            if (isLegacySource) {
                console.log(`📡 Legacy source channel detected: ${sourceChannel}`);
                // Treat as content feeder for backward compatibility
                await this.handleContentFeederChannel(message, text, entities, sourceChannel, config);
                return;
            }
            console.log(`⏭️ Ignoring message from non-monitored channel: ${sourceChannel}`);
        }
        catch (error) {
            console.error('Error handling channel post:', error);
        }
    }
    /**
     * Handles messages from Channel A (Proxy-Only Injection Source)
     * Extracts ONLY proxy links, ignores everything else
     */
    async handleProxyFeederChannel(text, entities, config) {
        // Extract proxy URLs from text
        const proxyUrls = (0, proxyProcessor_1.extractProxyUrls)(text);
        // Also extract proxies from entities (hidden hyperlinks)
        if (entities && entities.length > 0) {
            for (const entity of entities) {
                if (entity.type === 'text_link' && entity.url) {
                    const url = entity.url;
                    // Check if the URL is a proxy
                    if (url.match(/^(vless|vmess|ss|trojan|mtproto):\/\//i) ||
                        url.includes('t.me/proxy') ||
                        url.startsWith('tg://proxy')) {
                        proxyUrls.push(url);
                    }
                }
            }
        }
        if (proxyUrls.length === 0) {
            console.log(`⚠️ CHANNEL A: No proxies found in message, ignoring`);
            return;
        }
        console.log(`🔗 CHANNEL A: Found ${proxyUrls.length} proxy URLs`);
        // Save each proxy to the database pool
        for (const proxyUrl of proxyUrls) {
            try {
                const success = await proxyService_1.default.addProxy(proxyUrl);
                if (success) {
                    console.log(`✅ CHANNEL A: Proxy saved to pool: ${proxyUrl.substring(0, 50)}...`);
                }
                else {
                    console.log(`⚠️ CHANNEL A: Proxy duplicate: ${proxyUrl.substring(0, 50)}...`);
                }
            }
            catch (error) {
                console.error(`❌ CHANNEL A: Database error: ${proxyUrl.substring(0, 50)}...`, error);
            }
        }
        // Forward to proxy storage channel
        await this.forwardProxiesToStorageChannel(proxyUrls, config.proxy_storage_channel);
        console.log(`✅ CHANNEL A: Processing complete. Proxies saved and forwarded.`);
    }
    /**
     * Handles messages from Channel B (Human Admin Content Source)
     * Processes movie/series posts with rigorous text cleaning
     */
    async handleContentFeederChannel(message, text, entities, sourceChannel, config) {
        console.log(`📝 CHANNEL B: Original text length: ${text.length} characters, entities: ${entities.length}`);
        // RIGOROUS CLEANING: Remove proxies, hyperlinks, @mentions, promo text
        const cleanedText = (0, proxyProcessor_1.cleanSourceText)(text, entities);
        console.log(`🧹 CHANNEL B: Cleaned text length: ${cleanedText.length} characters`);
        // Validate cleaned text
        if (!cleanedText || cleanedText.length < 10) {
            console.log(`⚠️ CHANNEL B: Text too short after cleaning (${cleanedText.length} chars), ignoring`);
            return;
        }
        // Process media posts (photo/video with caption)
        if ('photo' in message || 'video' in message) {
            await this.handleMediaPost(message, cleanedText, sourceChannel, config);
        }
        // Process text-only posts
        else if ('text' in message) {
            await this.handleTextPost(message, cleanedText, sourceChannel, config);
        }
    }
    /**
     * Handles media posts (photo/video)
     */
    async handleMediaPost(message, cleanedText, sourceChannel, config) {
        let mediaFileId = '';
        let mediaType = 'photo';
        if ('photo' in message) {
            const photos = message.photo;
            mediaFileId = photos[photos.length - 1].file_id;
            mediaType = 'photo';
        }
        else if ('video' in message) {
            mediaFileId = message.video.file_id;
            mediaType = 'video';
        }
        const contentHash = (0, proxyProcessor_1.generateContentHash)(cleanedText, mediaFileId);
        // Check if already processed
        if (await postService_1.default.isPostProcessed(contentHash)) {
            console.log(`⏭️ CHANNEL B: Duplicate post detected, skipping`);
            return;
        }
        const requiredProxies = config.proxy_count;
        const proxies = await proxyService_1.default.dequeueProxies(requiredProxies);
        if (proxies.length < requiredProxies) {
            console.log(`⏳ CHANNEL B: Not enough proxies (need ${requiredProxies}, have ${proxies.length}), queueing post`);
            await postService_1.default.queuePost({
                source_channel: sourceChannel,
                message_id: message.message_id,
                media_type: mediaType,
                media_file_id: mediaFileId,
                cleaned_text: cleanedText,
                content_hash: contentHash,
                required_proxies: requiredProxies
            });
            return;
        }
        // Send the post
        await this.sendMediaPost(mediaType, mediaFileId, cleanedText, proxies, config);
        await postService_1.default.markPostProcessed(contentHash, sourceChannel, message.message_id);
    }
    /**
     * Handles text-only posts
     */
    async handleTextPost(message, cleanedText, sourceChannel, config) {
        const contentHash = (0, proxyProcessor_1.generateContentHash)(cleanedText);
        // Check if already processed
        if (await postService_1.default.isPostProcessed(contentHash)) {
            console.log(`⏭️ CHANNEL B: Duplicate post detected, skipping`);
            return;
        }
        const requiredProxies = config.proxy_count;
        const proxies = await proxyService_1.default.dequeueProxies(requiredProxies);
        if (proxies.length < requiredProxies) {
            console.log(`⏳ CHANNEL B: Not enough proxies (need ${requiredProxies}, have ${proxies.length}), queueing post`);
            await postService_1.default.queuePost({
                source_channel: sourceChannel,
                message_id: message.message_id,
                media_type: 'text',
                cleaned_text: cleanedText,
                content_hash: contentHash,
                required_proxies: requiredProxies
            });
            return;
        }
        // Send the post
        await this.sendTextPost(cleanedText, proxies, config);
        await postService_1.default.markPostProcessed(contentHash, sourceChannel, message.message_id);
    }
    /**
     * Sends a media post to target channel with professional formatting
     */
    async sendMediaPost(mediaType, fileId, text, proxies, config) {
        const finalMessage = (0, proxyProcessor_1.buildFinalMessageProfessional)(text, proxies, config.hyperlink_text || 'پروکسی', config.signature_text || '', config.signature_link || '');
        const sendOptions = {
            parse_mode: 'HTML',
            link_preview_options: { is_disabled: true }
        };
        try {
            if (mediaType === 'photo') {
                await this.bot.telegram.sendPhoto(config.target_channel_id, fileId, { caption: finalMessage, ...sendOptions });
            }
            else {
                await this.bot.telegram.sendVideo(config.target_channel_id, fileId, { caption: finalMessage, ...sendOptions });
            }
            console.log(`✅ CHANNEL B: Sent ${mediaType} post to target channel`);
        }
        catch (error) {
            console.error(`❌ CHANNEL B: Error sending ${mediaType} post:`, error);
            throw error;
        }
    }
    /**
     * Sends a text post to target channel with professional formatting
     */
    async sendTextPost(text, proxies, config) {
        const finalMessage = (0, proxyProcessor_1.buildFinalMessageProfessional)(text, proxies, config.hyperlink_text || 'پروکسی', config.signature_text || '', config.signature_link || '');
        const sendOptions = {
            parse_mode: 'HTML',
            link_preview_options: { is_disabled: true }
        };
        try {
            await this.bot.telegram.sendMessage(config.target_channel_id, finalMessage, sendOptions);
            console.log(`✅ CHANNEL B: Sent text post to target channel`);
        }
        catch (error) {
            console.error(`❌ CHANNEL B: Error sending text post:`, error);
            throw error;
        }
    }
}
exports.MessageHandler = MessageHandler;
//# sourceMappingURL=messageHandler.js.map