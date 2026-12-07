ALTER TABLE chat_view_once_media
 ADD COLUMN IF NOT EXISTS caption text CHECK (caption IS NULL OR char_length(caption) <= 2000);

-- Move older captions out of ordinary history. Only unexpired, unconsumed
-- media retain a caption for members who can still open the photo.
UPDATE chat_view_once_media AS media
SET caption = legacy.content
FROM (
 SELECT id, content, image_url FROM direct_messages WHERE image_url LIKE 'view-once:%'
 UNION ALL
 SELECT id, content, image_url FROM chat_group_messages WHERE image_url LIKE 'view-once:%'
) AS legacy
WHERE legacy.id = media.message_id
 AND legacy.image_url = 'view-once:' || media.id
 AND media.caption IS NULL AND media.photo_bytes IS NOT NULL AND media.expires_at > now()
 AND char_length(legacy.content) BETWEEN 1 AND 2000
 AND trim(legacy.content) NOT IN ('', '📷 Photo', '📷 Fotoğraf');

UPDATE direct_messages SET content = '📷 Photo' WHERE image_url LIKE 'view-once:%' AND content <> '📷 Photo';
UPDATE chat_group_messages SET content = '📷 Photo' WHERE image_url LIKE 'view-once:%' AND content <> '📷 Photo';
