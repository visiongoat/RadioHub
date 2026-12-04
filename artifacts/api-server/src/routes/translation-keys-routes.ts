import type { Express } from "express";

import { logger } from "../utils/logger";
import CacheManager from "../cache";
import { pgLocalization } from '../data/postgres-localization-store';
import type { TranslationInput } from '../data/postgres-localization-store';

async function findTranslationKey(key: string): Promise<any | null> {
  return (pgLocalization().findKey(key));
}

async function saveTranslationValue(input: TranslationInput): Promise<any> {
  return (pgLocalization().upsertTranslation(input));
}

export async function registerTranslationKeyRoutes(app: Express, deps: any) {
  const { requireAdmin } = deps;

  // ADMIN TRANSLATION KEYS API - Manage translation keys
  app.get("/api/admin/translation-keys", requireAdmin, async (req, res) => {
    try {
      // logger.log('🔑 Fetching admin translation keys...');
      
      // Get all translation keys from database
      const translationKeys = (await pgLocalization().getKeys());
      
      // logger.log(`✅ Found ${translationKeys.length} translation keys`);
      res.json(translationKeys);
    } catch (error) {
      console.error('Error fetching translation keys:', error);
      res.status(500).json({ error: 'Failed to fetch translation keys' });
    }
  });

  app.patch('/api/admin/translation-keys/bulk-update', requireAdmin, async (req, res) => {
    try {
      const updated = await pgLocalization().bulkUpdateKeyDefaults(req.body?.updates);
      if (updated) await CacheManager.clearByPattern('translations');
      res.json({ success: true, updated });
    } catch (error: any) {
      res.status(error?.status === 400 || error?.status === 409 ? error.status : 500)
        .json({ error: error?.status ? error.message : 'Failed to update translation source values' });
    }
  });

  // CREATE Translation Key - from admin form
  app.post("/api/admin/translation-keys", requireAdmin, async (req, res) => {
    try {
      const { bumpTranslationVersion } = await import('../services/translation-version');
      const { key, defaultValue, description, context, category, isPlural } = req.body;

      // Validate required fields
      if (!key || !defaultValue) {
        return void res.status(400).json({ error: 'Key and default value are required' });
      }

      // Check if key already exists
      const existingKey = await findTranslationKey(key);
      if (existingKey) {
        return void res.status(400).json({ error: 'Translation key already exists' });
      }

      // Create new translation key
      const input = {
        key,
        defaultValue,
        description: description || '',
        context: context || '',
        category: category || 'general',
        isPlural: isPlural || false,
        createdAt: new Date(),
        updatedAt: new Date()
      };
      const newKey = (await pgLocalization().createKey(input));

      logger.log(`✅ Created translation key: ${key}`);

      // Clear translation cache
      try {
        await CacheManager.clearByPattern('translations');
      } catch (error) {
        const cacheError = error as any;
        logger.log('⚠️ Cache clearing failed (non-critical)');
      }

      // Bump translation version
      await bumpTranslationVersion(`New key added: ${key}`);

      res.status(201).json(newKey);
    } catch (error) {
      console.error('Error creating translation key:', error);
      if ((error as any).code === '23505') {
        return void res.status(400).json({ error: 'Translation key already exists' });
      }
      res.status(500).json({ error: 'Failed to create translation key' });
    }
  });

  // UPDATE Translation Key
  app.put("/api/admin/translation-keys/:id", requireAdmin, async (req, res) => {
    try {
      const { bumpTranslationVersion } = await import('../services/translation-version');
      const { id } = req.params;
      const { key, defaultValue, description, context, category, isPlural } = req.body;

      // Find and update the key
      const updatedKey = (await pgLocalization().updateKey(String(id), { key, defaultValue, description, context, category, isPlural }));

      if (!updatedKey) {
        return void res.status(404).json({ error: 'Translation key not found' });
      }

      logger.log(`✅ Updated translation key: ${key}`);

      // Clear translation cache
      try {
        await CacheManager.clearByPattern('translations');
      } catch (error) {
        const cacheError = error as any;
        logger.log('⚠️ Cache clearing failed (non-critical)');
      }

      // Bump translation version
      await bumpTranslationVersion(`Key updated: ${key}`);

      res.json(updatedKey);
    } catch (error) {
      console.error('Error updating translation key:', error);
      res.status(500).json({ error: 'Failed to update translation key' });
    }
  });

  // DELETE Translation Key
  app.delete("/api/admin/translation-keys/:id", requireAdmin, async (req, res) => {
    try {
      const { bumpTranslationVersion } = await import('../services/translation-version');
      const { id } = req.params;

      // Find and delete the key
      const deletedKey = (await pgLocalization().deleteKey(String(id)));

      if (!deletedKey) {
        return void res.status(404).json({ error: 'Translation key not found' });
      }

      // Also delete all translations for this key


      logger.log(`✅ Deleted translation key: ${deletedKey.key}`);

      // Clear translation cache
      try {
        await CacheManager.clearByPattern('translations');
      } catch (error) {
        const cacheError = error as any;
        logger.log('⚠️ Cache clearing failed (non-critical)');
      }

      // Bump translation version
      await bumpTranslationVersion(`Key deleted: ${deletedKey.key}`);

      res.json({ success: true, message: 'Translation key deleted' });
    } catch (error) {
      console.error('Error deleting translation key:', error);
      res.status(500).json({ error: 'Failed to delete translation key' });
    }
  });

  // Seed missing English auth translations
  app.post("/api/admin/seed-auth-translations", requireAdmin, async (req, res) => {
    try {
      const { bumpTranslationVersion } = await import('../services/translation-version');
      logger.log('🔐 Adding missing English auth translations...');
      
      const authTranslations = [
        // Auth common keys
        { key: 'auth_login_title', defaultValue: 'Welcome Back', en: 'Welcome Back' },
        { key: 'auth_login_subtitle', defaultValue: 'Login to your account to sync your favorites across all devices.', en: 'Login to your account to sync your favorites across all devices.' },
        { key: 'auth_register_title', defaultValue: 'Create Account', en: 'Create Account' },
        { key: 'auth_register_subtitle', defaultValue: 'Join MegaRadio and start your global radio journey today.', en: 'Join MegaRadio and start your global radio journey today.' },
        { key: 'auth_no_account', defaultValue: 'Don\'t have an account?', en: 'Don\'t have an account?' },
        { key: 'auth_have_account', defaultValue: 'Already have an account?', en: 'Already have an account?' },
        { key: 'auth_sign_up', defaultValue: 'Sign Up', en: 'Sign Up' },
        { key: 'auth_sign_in', defaultValue: 'Sign In', en: 'Sign In' },
        { key: 'auth_continue_with', defaultValue: 'Continue with', en: 'Continue with' },
        { key: 'auth_manage_profile', defaultValue: 'Manage Your Profile', en: 'Manage Your Profile' },
        { key: 'auth_enjoy_listening', defaultValue: 'Enjoy', en: 'Enjoy' },
        { key: 'auth_listening', defaultValue: 'Listening', en: 'Listening' },
        { key: 'auth_email_placeholder', defaultValue: 'E-Mail', en: 'E-Mail' },
        { key: 'auth_password_placeholder', defaultValue: 'Password', en: 'Password' },
        { key: 'auth_login_button', defaultValue: 'Einloggen', en: 'Login' },
        { key: 'auth_forgot_password', defaultValue: 'Passwort vergessen', en: 'Forgot Password?' },
        
        // Additional auth keys from other components
        { key: 'login', defaultValue: 'Login', en: 'Login' },
        { key: 'login_manage_profile', defaultValue: 'Manage your profile', en: 'Manage your profile' },
        { key: 'login_enjoy_listen', defaultValue: 'Enjoy when you listen', en: 'Enjoy when you listen' },
        { key: 'email', defaultValue: 'E-Mail', en: 'E-Mail' },
        { key: 'password', defaultValue: 'Password', en: 'Password' },
        { key: 'logging_in', defaultValue: 'Logging in...', en: 'Logging in...' },
        { key: 'log_in', defaultValue: 'Log in', en: 'Log in' },
        { key: 'forgot_password', defaultValue: 'Forget your password?', en: 'Forget your password?' },
        { key: 'back_to_radio', defaultValue: 'Back to Radio', en: 'Back to Radio' },
        { key: 'auth_create_account', defaultValue: 'Create Account', en: 'Create Account' },
        { key: 'auth_create_account_description', defaultValue: 'Join our radio community and discover amazing stations', en: 'Join our radio community and discover amazing stations' },
        { key: 'auth_continue_with_google', defaultValue: 'Continue with Google', en: 'Continue with Google' },
        { key: 'auth_continue_with_apple', defaultValue: 'Continue with Apple', en: 'Continue with Apple' },
        { key: 'auth_continue_with_facebook', defaultValue: 'Continue with Facebook', en: 'Continue with Facebook' },
        { key: 'auth_continue_with_email', defaultValue: 'Or continue with email', en: 'Or continue with email' },
        { key: 'auth_full_name_label', defaultValue: 'Full Name', en: 'Full Name' },
        { key: 'auth_username_label', defaultValue: 'Username', en: 'Username' },
        { key: 'auth_choose_unique_username', defaultValue: 'Choose a unique username', en: 'Choose a unique username' },
        { key: 'auth_email_label', defaultValue: 'Email Address', en: 'Email Address' },
        { key: 'auth_enter_email', defaultValue: 'Enter your email address', en: 'Enter your email address' },
        { key: 'auth_password_label', defaultValue: 'Password', en: 'Password' },
        { key: 'auth_enter_password', defaultValue: 'Create a strong password', en: 'Create a strong password' },
        
        // Modal auth keys
        { key: 'auth_email_required', defaultValue: 'Email is required', en: 'Email is required' },
        { key: 'auth_password_required', defaultValue: 'Password is required', en: 'Password is required' },
        { key: 'auth_invalid_credentials', defaultValue: 'Invalid email or password', en: 'Invalid email or password' },
        { key: 'auth_network_error', defaultValue: 'Network error. Please try again.', en: 'Network error. Please try again.' }
      ];
      
      logger.log(`📝 Processing ${authTranslations.length} auth translation keys...`);
      
      for (const item of authTranslations) {
        {
          const key = await pgLocalization().upsertKey({ key: item.key, defaultValue: item.defaultValue, category: 'auth' });
          await pgLocalization().upsertTranslation({ keyId: key._id, language: 'en', value: item.en, isCompleted: true });
          continue;
        }
        // Create or update the translation key

      }
      
      // Clear English translation cache to ensure fresh data is served
      try {
        await CacheManager.clearByPattern('translations');
        logger.log('🔄 Cleared English translations cache');
      } catch (cacheError: any) {
        logger.log('⚠️ Cache clearing failed (non-critical):', cacheError?.message);
      }
      
      logger.log('🎉 Successfully added all missing English auth translations!');
      
      // Bump translation version
      await bumpTranslationVersion('English auth translations added');
      
      res.json({ 
        success: true,
        message: `Added ${authTranslations.length} English auth translations`, 
        count: authTranslations.length 
      });
    } catch (error) {
      console.error('❌ Error adding English auth translations:', error);
      res.status(500).json({ error: 'Failed to add English auth translations' });
    }
  });

  // Seed Turkish genre translations
  app.post("/api/admin/seed-turkish-genres", requireAdmin, async (req, res) => {
    try {
      const { bumpTranslationVersion } = await import('../services/translation-version');
      // Turkish translations for all genre descriptions
      const turkishTranslations = {
        'genre_description_rock': 'Rock müziğinin gücü ve enerjisini efsanevi klasiklerden modern hitlere kadar yaşayın. Gitar odaklı marşlar, güçlü vokaller und zamansız rock şarkıları içeren radyo istasyonları dinleyin.',
        'genre_description_music': 'Tüm türlerden und dönemlerden inanılmaz çeşitlilikte müziği keşfedin. Klasik şaheserlerden son hitlere, dünya müziğinden underground seslere kadar her şeyi bulun.',
        'genre_description_classical': 'Klasik müziğin zamansız güzelliğini keşfedin. Tarihin en büyük bestecilerinin orkestra şaheserlerini, oda müziğini und klasik bestelerini dinleyin.',
        'genre_description_news': 'Dünyadan en son haberler und güncel olaylarla bilgili kalın. Haber radyo istasyonlarımız siyaset, iş dünyası, spor und son dakika haberlerinin kapsamlı coverage\'ını sağlar.',
        'genre_description_hits': 'Geçmişten und günümüzden en büyük hitleri dinleyin. Hit radyo istasyonlarımız radyo dalgalarına und streaming listelerine hakim olan en popüler şarkıları çalar.',
        'genre_description_jazz': 'Jazz\'ın sofistike seslerine kendinizi kaptırın. Smooth jazz\'dan bebop\'a kadar, efsanevi und çağdaş jazz ustalarının en iyi müziklerini keşfedin.',
        'genre_description_entretenimiento': 'En iyi eğlence programlarının tadını çıkarın. Müzik, talk show\'lar, komedi und çeşitli içeriklerle gün boyunca eğlenceli kalın.',
        'genre_description_radio': 'Radyo dünyasının en iyi içeriklerini keşfedin. Talk show\'lardan müzik programlarına, haber bültenlerinden eğlence içeriklerine kadar.',
        'genre_description_estaci-n': 'İstasyon programlarının zengin içeriklerini keşfedin. Çeşitli müzik türleri und programlarla dolu radyo deneyiminin tadını çıkarın.'
      };

      let addedCount = 0;
      let updatedCount = 0;

      for (const [keyName, turkishValue] of Object.entries(turkishTranslations)) {
        // Find the translation key
        const translationKey = await findTranslationKey(keyName);
        if (!translationKey) {
          logger.log(`⚠️  Translation key not found: ${keyName}`);
          continue;
        }

        {
          const existing = await pgLocalization().findTranslation(translationKey._id, 'tr');
          await pgLocalization().upsertTranslation({ keyId: translationKey._id, language: 'tr', value: turkishValue, isCompleted: true });
          if (existing) updatedCount++; else addedCount++;
          continue;
        }

        // Check if Turkish translation exists

      }

      // Clear Turkish translation cache
      const cacheKey = `translations:tr`;
      await CacheManager.del(cacheKey);
      logger.log('🔄 Cleared Turkish translations cache');

      // Bump translation version
      await bumpTranslationVersion('Turkish genre translations seeded');

      res.json({ 
        success: true, 
        added: addedCount,
        updated: updatedCount,
        total: addedCount + updatedCount,
        message: `Turkish genre translations seeded successfully. Added: ${addedCount}, Updated: ${updatedCount}`
      });

    } catch (error) {
      console.error('Error seeding Turkish genre translations:', error);
      res.status(500).json({ error: 'Failed to seed Turkish genre translations' });
    }
  });

  // Get all translations for admin filtering
  app.get("/api/admin/all-translations", requireAdmin, async (req, res) => {
    try {
      const { view, language, keyId } = req.query;
      // IDs/codes are stored as text; migrated IDs and multi-part locale codes
      // must remain readable. SQL binds these filters as parameters.
      const validFilter = (value: unknown) => typeof value === 'string' && value.trim().length > 0 &&
        value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value);
      if ((view !== undefined && view !== 'summary') ||
          (language !== undefined && !validFilter(language)) ||
          (keyId !== undefined && !validFilter(keyId)) ||
          (view === 'summary' && (language !== undefined || keyId !== undefined))) {
        return void res.status(400).json({ error: 'Use view=summary, or a valid language and/or translation key ID' });
      }
      if (view === 'summary') return void res.json(await pgLocalization().adminTranslationCompletion());
      if (language !== undefined || keyId !== undefined) {
        return void res.json(await pgLocalization().adminTranslationValues({
          language: typeof language === 'string' ? language : undefined,
          keyId: typeof keyId === 'string' ? keyId : undefined,
        }));
      }
      // Keep the original unfiltered contract for existing API consumers.
      const allTranslations = (await pgLocalization().listTranslations());
      res.json(allTranslations);
    } catch (error) {
      console.error('Error fetching all translations:', error);
      res.status(500).json({ error: 'Failed to fetch all translations' });
    }
  });

  // Bulk upsert translations for admin
  app.post("/api/admin/translations/bulk-upsert", requireAdmin, async (req, res) => {
    try {
      const { bumpTranslationVersion } = await import('../services/translation-version');
      const { translations } = req.body;
      
      if (!Array.isArray(translations) || translations.length > 10_000 || translations.some((item) => !item ||
        typeof item.keyId !== 'string' || !item.keyId || typeof item.language !== 'string' || !item.language ||
        typeof item.value !== 'string' || (item.isCompleted !== undefined && typeof item.isCompleted !== 'boolean'))) {
        return void res.status(400).json({ error: 'Invalid translations data' });
      }

      {
        const updated = await pgLocalization().bulkUpsertTranslations(translations);
        await bumpTranslationVersion('Bulk translations upserted');
        await CacheManager.clearByPattern('translations');
        return void res.json({ success: true, updated });
      }
      
      
    } catch (error) {
      console.error('Error bulk upserting translations:', error);
      res.status(500).json({ error: 'Failed to bulk upsert translations' });
    }
  });

  // QUICK FIX: Add missing Turkish genre translations (temporary endpoint)
  app.post("/api/fix-turkish-genres", requireAdmin, async (req, res) => {
    try {
      const { bumpTranslationVersion } = await import('../services/translation-version');
      const turkishTranslations = [
        { key: 'genre_description_rock', value: 'Rock müziğinin gücü und enerjisini efsanevi klasiklerden modern hitlere kadar yaşayın. Gitar odaklı marşlar, güçlü vokaller und zamansız rock şarkıları içeren radyo istasyonları dinleyin.' },
        { key: 'genre_description_music', value: 'Tüm türlerden und dönemlerden inanılmaz çeşitlilikte müziği keşfedin. Klasik şaheserlerden son hitlere, dünya müziğinden underground seslere kadar her şeyi bulun.' },
        { key: 'genre_description_classical', value: 'Klasik müziğin zamansız güzelliğini keşfedin. Tarihin en büyük bestecilerinin orkestra şaheserlerini, oda müziğini und klasik bestelerini dinleyin.' },
        { key: 'genre_description_news', value: 'Dünyadan en son haberler und güncel olaylarla bilgili kalın. Haber radyo istasyonlarımız siyaset, iş dünyası, spor und son dakika haberlerinin kapsamlı coverage\'ını sağlar.' },
        { key: 'genre_description_hits', value: 'Geçmişten und günümüzden en büyük hitleri dinleyin. Hit radyo istasyonlarımız radyo dalgalarına und streaming listelerine hakim olan en popüler şarkıları çalar.' },
        { key: 'genre_description_jazz', value: 'Jazz\'ın sofistike seslerine kendinizi kaptırın. Smooth jazz\'dan bebop\'a kadar, efsanevi und çağdaş jazz ustalarının en iyi müziklerini keşfedin.' },
        { key: 'genre_description_entretenimiento', value: 'En iyi eğlence programlarının tadını çıkarın. Müzik, talk show\'lar, komedi und çeşitli içeriklerle gün boyunca eğlenceli kalın.' },
        { key: 'genre_description_radio', value: 'Radyo dünyasının en iyi içeriklerini keşfedin. Talk show\'lardan müzik programlarına, haber bültenlerinden eğlence içeriklerine kadar.' },
        { key: 'genre_description_estaci-n', value: 'İstasyon programlarının zengin içeriklerini keşfedin. Çeşitli müzik türleri und programlarla dolu radyo deneyiminin tadını çıkarın.' }
      ];

      let addedCount = 0;
      let updatedCount = 0;

      for (const { key, value } of turkishTranslations) {
        const translationKey = await findTranslationKey(key);
        if (!translationKey) continue;

        {
          const existing = await pgLocalization().findTranslation(translationKey._id, 'tr');
          await pgLocalization().upsertTranslation({ keyId: translationKey._id, language: 'tr', value, isCompleted: true });
          if (existing) updatedCount++; else addedCount++;
          continue;
        }


      }

      // Clear cache (safe approach) - simplified
      logger.log('Skipping cache clear for now - focusing on data fix');

      // Bump translation version
      await bumpTranslationVersion('Turkish genre translations fixed');

      res.json({ 
        success: true, 
        added: addedCount,
        updated: updatedCount,
        message: `Turkish genre translations fixed. Added: ${addedCount}, Updated: ${updatedCount}`
      });

    } catch (error) {
      console.error('Error fixing Turkish genre translations:', error);
      res.status(500).json({ error: 'Failed to fix Turkish genre translations' });
    }
  });

  // SEED: Add missing station page translation keys
  app.post("/api/seed-station-translations", requireAdmin, async (req, res) => {
    try {
      const { bumpTranslationVersion } = await import('../services/translation-version');
      
      const keysToAdd = [
        { key: 'station_about_station', defaultValue: 'About the station', description: 'Station detail page - About section title' },
        { key: 'station_similar_radios', defaultValue: 'Similar Radios', description: 'Station detail page - Similar radios section title' },
        { key: 'station_more_from_country', defaultValue: 'More from {COUNTRY}', description: 'Station detail page - More from country section. Use {COUNTRY} placeholder' },
        { key: 'nav_login', defaultValue: 'Log in', description: 'Header navigation - Login button text' },
        { key: 'button_search_youtube', defaultValue: 'Search on YouTube', description: 'Station detail page - YouTube search button tooltip' },
        { key: 'button_search_spotify', defaultValue: 'Search on Spotify', description: 'Station detail page - Spotify search button tooltip' },
        { key: 'button_search_deezer', defaultValue: 'Search on Deezer', description: 'Station detail page - Deezer search button tooltip' },
        { key: 'button_share_station', defaultValue: 'Share Station', description: 'Station detail page - Share button tooltip' },
        { key: 'station_media_group_radios', defaultValue: 'Media Group Radios', description: 'Station detail page - Media group radios section title' },
      ];
      
      let createdCount = 0;
      let existsCount = 0;
      
      for (const keyData of keysToAdd) {
        const existing = await findTranslationKey(keyData.key);
        {
          const key = await pgLocalization().upsertKey({ ...keyData, category: 'station' }, true);
          await pgLocalization().upsertTranslation({ keyId: key._id, language: 'en', value: keyData.defaultValue, isCompleted: true });
          if (existing) existsCount++; else createdCount++;
          continue;
        }
        
      }
      
      // Clear cache
      try {
        await CacheManager.clearByPattern('translations');
      } catch (cacheError) {
        logger.log('⚠️ Cache clearing failed (non-critical)');
      }
      
      await bumpTranslationVersion('Station page translation keys seeded');
      
      res.json({
        success: true,
        created: createdCount,
        existing: existsCount,
        message: `Station page translations seeded. Created: ${createdCount}, Already existed: ${existsCount}. Now run auto-translation from admin panel.`
      });
    } catch (error) {
      console.error('Error seeding station translations:', error);
      res.status(500).json({ error: 'Failed to seed station translations' });
    }
  });

  // QUICK FIX: Fix German translations - remove all English words
  app.post("/api/fix-german-translations", requireAdmin, async (req, res) => {
    try {
      const { bumpTranslationVersion } = await import('../services/translation-version');
      const germanTranslations = [
        // ML RECOMMENDATIONS
        { key: 'ml_reason_popular_station', value: 'Beliebter Sender' },
        { key: 'ml_reason_great_for_discovering', value: 'Großartig zum Entdecken neuer Musik' },
        { key: 'ml_why_recommendation', value: 'Warum diese Empfehlung:' },
        { key: 'ml_high_confidence_match', value: 'Hohe Übereinstimmung' },
        { key: 'ml_reason_similar_listeners', value: '{count} ähnliche Hörer' },
        { key: 'ml_reason_avg_listen_time', value: 'Durchschn. Hörzeit: {duration}s' },
        { key: 'ml_reason_popular_in_country', value: 'Beliebt in {country}' },
        { key: 'ml_reason_votes', value: '{count} Stimmen' },
        { key: 'ml_reason_similar_genres', value: 'Ähnliche Genres: {genres}' },
        { key: 'ml_reason_same_country', value: 'Gleiches Land: {country}' },
        { key: 'ml_reason_same_language', value: 'Gleiche Sprache: {language}' },
        { key: 'ml_reason_matches_country_preference', value: 'Entspricht Ihrer Länderpräferenz' },
        // MOODS
        { key: 'mood_energetic', value: 'Energiegeladen' },
        { key: 'mood_relaxed', value: 'Entspannt' },
        { key: 'mood_focused', value: 'Konzentriert' },
        { key: 'mood_nostalgic', value: 'Nostalgisch' },
        { key: 'mood_party', value: 'Feierlaune' },
        { key: 'mood_chill', value: 'Gelassen' },
        { key: 'mood_all', value: 'Alle Stimmungen' },
        { key: 'mood_selector', value: 'Wie fühlen Sie sich?' },
        { key: 'mood_description', value: 'Wählen Sie Ihre Stimmung für bessere Empfehlungen' },
        // FOR YOU PAGE
        { key: 'nav_for_you', value: 'Für Sie' },
        { key: 'for_you_subtitle', value: 'Personalisierte Sender basierend auf Ihrem Geschmack' },
        { key: 'your_music_profile', value: 'Ihr Musikprofil' },
        { key: 'profile_description', value: 'Basierend auf Ihrem Hörverlauf' },
        { key: 'avg_listen_time', value: 'Durchschnittliche Hörzeit' },
        { key: 'stations_played', value: 'Gespielte Sender' },
        { key: 'profile_strength', value: 'Profilstärke' },
        { key: 'total_sessions', value: 'Sitzungen gesamt' },
        { key: 'preferred_genres', value: 'Ihre bevorzugten Genres' },
        { key: 'preferred_countries', value: 'Ihre bevorzugten Länder' },
        { key: 'personalized_for_you', value: 'Personalisiert für Sie' },
        { key: 'trending_now', value: 'Derzeit im Trend' },
        { key: 'discover_new', value: 'Neues entdecken' },
        { key: 'based_on_genres', value: 'Basierend auf Ihren Genres' },
        { key: 'no_recommendations', value: 'Keine Empfehlungen' },
        { key: 'no_recommendations_desc', value: 'Beginnen Sie zu hören, um personalisierte Empfehlungen zu erhalten' },
        { key: 'browse_stations', value: 'Sender durchsuchen' },
        { key: 'homepage_see_all', value: 'Alle anzeigen' },
        { key: 'personalized_description', value: 'Basierend auf Ihren Hörgewohnheiten und Vorlieben' },
        { key: 'trending_description', value: 'Beliebte Sender, über die alle sprechen' },
        // USER MENU
        { key: 'user_menu_signed_in_as', value: 'Angemeldet als' },
        { key: 'user_menu_your_favorites', value: 'Ihre Favoriten' },
        { key: 'user_menu_discover', value: 'Entdecken' },
        { key: 'user_menu_records', value: 'Aufzeichnungen' },
        { key: 'user_menu_profile', value: 'Profil' },
        { key: 'profile_nav_favorites', value: 'Favoriten' },
        { key: 'profile_nav_discover', value: 'Entdecken' },
        { key: 'profile_nav_records', value: 'Aufzeichnungen' },
        { key: 'profile_nav_profile', value: 'Profil' },
        // REGIONS & SEARCH
        { key: 'regions_search_countries', value: 'Länder durchsuchen...' },
        { key: 'regions_search_cities', value: 'Städte durchsuchen...' },
        { key: 'regions_search_stations', value: 'Sender durchsuchen...' },
        { key: 'regions_all_genres', value: 'Alle Genres' },
        { key: 'regions_popular_in_region', value: 'Beliebt in dieser Region' },
        // COMMON
        { key: 'all', value: 'Alle' },
        { key: 'latest', value: 'Neueste' },
        { key: 'recent', value: 'Kürzlich' },
      ];

      let updatedCount = 0;
      for (const item of germanTranslations) {
        const keyDoc = await findTranslationKey(item.key);
        if (keyDoc) {
          await saveTranslationValue({ keyId: keyDoc._id, language: 'de', value: item.value, isCompleted: true, lastModified: new Date() });
          updatedCount++;
        }
      }

      await CacheManager.clearByPattern('translations');
      await bumpTranslationVersion('German translations fixed');

      res.json({ success: true, updated: updatedCount });
    } catch (error) {
      console.error('Error fixing German translations:', error);
      res.status(500).json({ error: 'Failed to fix German translations' });
    }
  });

  // Seed Turkish UI translations — nav, homepage sections, common strings
  // Run once after deploy: POST /api/admin/seed-turkish-ui
  app.post('/api/admin/seed-turkish-ui', requireAdmin, async (req, res) => {
    try {
      const result = await seedTurkishUiTranslations({ force: req.body?.force === true });
      res.json(result);
    } catch (error) {
      console.error('Error seeding Turkish UI translations:', error);
      res.status(500).json({ error: 'Failed to seed Turkish UI translations' });
    }
  });
}

export async function seedTurkishUiTranslations(options: { force?: boolean } = {}): Promise<{ success: boolean; upserted: number; skipped: number; total: number }> {
  const turkishUi: Array<{ key: string; value: string }> = [
        // Navigation
        { key: 'nav_home',                             value: 'Ana Sayfa' },
        { key: 'nav_genres',                           value: 'Türler' },
        { key: 'nav_about',                            value: 'Hakkımızda' },
        { key: 'nav_contact',                          value: 'İletişim' },
        { key: 'nav_apps',                             value: 'Uygulamalar' },
        { key: 'nav_feedback',                         value: 'Geri Bildirim' },
        { key: 'nav_regions',                          value: 'Ülkeler' },
        { key: 'nav_stations',                         value: 'İstasyonlar' },
        { key: 'nav_login',                            value: 'Giriş Yap' },
        { key: 'nav_for_you',                          value: 'Sizin İçin' },
        // Header
        { key: 'header_welcome_message',               value: "Mega Radio'ya Hoş Geldiniz" },
        { key: 'header_get_mobile_app',                value: 'Mobil Uygulama' },
        { key: 'add_station',                          value: 'İstasyon Ekle' },
        { key: 'country',                              value: 'Ülke' },
        { key: 'search_countries_placeholder',         value: 'Ülke ara...' },
        // Hero / search
        { key: 'hero_search_placeholder',             value: 'Radyo istasyonu ara...' },
        { key: 'searching',                            value: 'Aranıyor...' },
        { key: 'station_found',                        value: 'istasyon bulundu' },
        { key: 'stations_found',                       value: 'istasyon bulundu' },
        // Homepage sections
        { key: 'homepage_genres',                      value: 'Türler' },
        { key: 'homepage_popular_stations',            value: 'Popüler İstasyonlar' },
        { key: 'homepage_see_all',                     value: 'Tümünü Gör' },
        { key: 'homepage_all_stations',                value: 'Tüm İstasyonlar' },
        { key: 'homepage_your_favorites',              value: 'Favorileriniz' },
        { key: 'homepage_discover_genres',             value: 'Türleri Keşfedin' },
        { key: 'homepage_stations_near_you',           value: 'Yakınızdaki İstasyonlar' },
        { key: 'homepage_community_favorites',         value: 'Topluluk Favorileri' },
        // Common actions
        { key: 'loading',                              value: 'Yükleniyor...' },
        { key: 'see_more',                             value: 'Daha Fazla Göster' },
        { key: 'all',                                  value: 'Tümü' },
        { key: 'latest',                               value: 'En Yeni' },
        { key: 'recent',                               value: 'Son' },
        { key: 'browse_stations',                      value: 'İstasyonlara Göz At' },
        // Auth / signup
        { key: 'sign_up',                              value: 'Kayıt Ol' },
        { key: 'sign_up_for_more_features',            value: 'Daha fazla özellik için kaydolun' },
        { key: 'favorites_recording_statistics_and_more', value: 'Favoriler, kayıt, istatistikler ve daha fazlası' },
        { key: 'auth_sign_up',                         value: 'Kayıt Ol' },
        // User / social
        { key: 'user_anonymous',                       value: 'Anonim' },
        { key: 'user_follow',                          value: 'Takip Et' },
        { key: 'user_unfollow',                        value: 'Takibi Bırak' },
        { key: 'user_menu_signed_in_as',               value: 'Oturum açık:' },
        { key: 'user_menu_your_favorites',             value: 'Favorileriniz' },
        { key: 'user_menu_discover',                   value: 'Keşfet' },
        { key: 'user_menu_records',                    value: 'Kayıtlar' },
        { key: 'user_menu_profile',                    value: 'Profil' },
        { key: 'profile_nav_favorites',                value: 'Favoriler' },
        { key: 'profile_nav_discover',                 value: 'Keşfet' },
        { key: 'profile_nav_records',                  value: 'Kayıtlar' },
        { key: 'profile_nav_profile',                  value: 'Profil' },
        // Genre page
        { key: 'genres_breadcrumb',                    value: 'Türler' },
        // Regions / search
        { key: 'regions_search_countries',             value: 'Ülke ara...' },
        { key: 'regions_search_cities',                value: 'Şehir ara...' },
        { key: 'regions_search_stations',              value: 'İstasyon ara...' },
        { key: 'regions_all_genres',                   value: 'Tüm Türler' },
        { key: 'regions_popular_in_region',            value: 'Bu bölgede popüler' },
        // ML / recommendations
        { key: 'ml_reason_popular_station',            value: 'Popüler İstasyon' },
        { key: 'ml_reason_great_for_discovering',      value: 'Yeni müzik keşfetmek için harika' },
        { key: 'ml_why_recommendation',                value: 'Neden bu öneri:' },
        { key: 'ml_high_confidence_match',             value: 'Yüksek eşleşme' },
        { key: 'ml_reason_similar_listeners',          value: '{count} benzer dinleyici' },
        { key: 'ml_reason_avg_listen_time',            value: 'Ort. dinleme süresi: {duration}s' },
        { key: 'ml_reason_popular_in_country',         value: "{country}'de popüler" },
        { key: 'ml_reason_votes',                      value: '{count} oy' },
        { key: 'ml_reason_similar_genres',             value: 'Benzer türler: {genres}' },
        { key: 'ml_reason_same_country',               value: 'Aynı ülke: {country}' },
        { key: 'ml_reason_same_language',              value: 'Aynı dil: {language}' },
        { key: 'ml_reason_matches_country_preference', value: 'Ülke tercihinize uygun' },
        // Moods
        { key: 'mood_energetic',                       value: 'Enerjik' },
        { key: 'mood_relaxed',                         value: 'Rahat' },
        { key: 'mood_focused',                         value: 'Odaklı' },
        { key: 'mood_nostalgic',                       value: 'Nostaljik' },
        { key: 'mood_party',                           value: 'Parti' },
        { key: 'mood_chill',                           value: 'Sakin' },
        { key: 'mood_all',                             value: 'Tüm Ruh Halleri' },
        { key: 'mood_selector',                        value: 'Nasıl hissediyorsunuz?' },
        { key: 'mood_description',                     value: 'Daha iyi öneriler için ruh halinizi seçin' },
        // For-you page
        { key: 'for_you_subtitle',                     value: 'Zevkinize göre kişiselleştirilmiş istasyonlar' },
        { key: 'your_music_profile',                   value: 'Müzik Profiliniz' },
        { key: 'profile_description',                  value: 'Dinleme geçmişinize göre' },
        { key: 'avg_listen_time',                      value: 'Ortalama Dinleme Süresi' },
        { key: 'stations_played',                      value: 'Çalınan İstasyonlar' },
        { key: 'profile_strength',                     value: 'Profil Gücü' },
        { key: 'total_sessions',                       value: 'Toplam Oturum' },
        { key: 'preferred_genres',                     value: 'Tercihleriniz: Türler' },
        { key: 'preferred_countries',                  value: 'Tercihleriniz: Ülkeler' },
        { key: 'personalized_for_you',                 value: 'Size Özel' },
        { key: 'trending_now',                         value: 'Şu An Trend' },
        { key: 'discover_new',                         value: 'Yeni Keşfet' },
        { key: 'based_on_genres',                      value: 'Türlerinize göre' },
        { key: 'no_recommendations',                   value: 'Öneri yok' },
        { key: 'no_recommendations_desc',             value: 'Kişiselleştirilmiş öneriler almak için dinlemeye başlayın' },
        { key: 'personalized_description',             value: 'Dinleme alışkanlıklarınıza ve tercihlerinize göre' },
        { key: 'trending_description',                 value: 'Herkesin konuştuğu popüler istasyonlar' },
        // Station detail
        { key: 'station_about_station',                value: 'İstasyon Hakkında' },
        { key: 'station_similar_radios',               value: 'Benzer Radyolar' },
        { key: 'station_more_from_country',            value: "{COUNTRY}'den Daha Fazlası" },
        { key: 'station_media_group_radios',           value: 'Medya Grubu Radyoları' },
        { key: 'button_search_youtube',                value: "YouTube'da Ara" },
        { key: 'button_search_spotify',                value: "Spotify'da Ara" },
        { key: 'button_search_deezer',                 value: "Deezer'da Ara" },
        { key: 'button_share_station',                 value: 'İstasyonu Paylaş' },
        // === 15 REQUIRED SEO KEYS (hasCompleteSeoTranslations gate) ===
        // These must exist or /sitemap-main-tr.xml returns 410 Gone and Bing
        // stops indexing /tr pages. Values match the hardcoded Turkish fallbacks
        // already in seo-config.ts so output is consistent whether served from
        // DB or the inline fallback table.
        { key: 'default_station_about',               value: '{station_name} istasyonunu Mega Radio üzerinden ücretsiz dinle. 120+ ülkeden canlı radyo yayını.' },
        { key: 'from',                                 value: 'dan' },
        { key: 'genres',                               value: 'Türler' },
        { key: 'station_additional_info',              value: "Mega Radio'da ücretsiz dinle. 60.000+ radyo istasyonu, 120+ ülke." },
        { key: 'live_radio',                           value: 'canlı radyo' },
        { key: 'online_radio',                         value: 'çevrimiçi radyo' },
        { key: 'radio_streaming',                      value: 'radyo yayını' },
        { key: 'hero_worlds_best_radio',               value: 'Mega Radio: 120 Ülkeden Ücretsiz Canlı Radyo Yayını' },
        { key: 'hero_over_100_countries',              value: '120+ ülkeden 60.000+ radyo istasyonu' },
        { key: 'hero_listen_everywhere',               value: 'Her yerde, her zaman ücretsiz dinle' },
        { key: 'popular_genres_title',                 value: 'Popüler Radyo Türleri' },
        { key: 'popular_countries_title',              value: 'Ülkelere Göre Radyo İstasyonları' },
      ];

  const definitions = await pgLocalization().getKeys(turkishUi.map(item => item.key));
  const existingKeys = new Set(definitions.map(key => key.key));
  const skipped = turkishUi.filter(item => !existingKeys.has(item.key)).length;
  const upserted = await pgLocalization().seedTranslationBundle(definitions,
    { tr: Object.fromEntries(turkishUi.map(item => [item.key, item.value])) }, 'turkish-ui',
    { bumpVersion: true, overwriteExisting: options.force === true });
  if (upserted) await CacheManager.clearByPattern('translations');
  logger.log(`✅ Turkish UI translations seeded: ${upserted} upserted, ${skipped} key(s) not found`);
  return { success: true, upserted, skipped, total: turkishUi.length };
}

export async function seedSeoTranslationKeys(): Promise<void> {
  const seoKeys = [
    { key: 'seo_from', defaultValue: 'from', category: 'seo' },
    { key: 'seo_listen_live_online', defaultValue: 'Listen Live Online', category: 'seo' },
    // 15 keys required by hasCompleteSeoTranslations() for a language to qualify
    // for the sitemap. Without these the sitemap returns 410 Gone for that language.
    { key: 'default_station_about', defaultValue: 'Listen to {station_name} live on Mega Radio. Free live radio streaming from 120+ countries.', category: 'seo' },
    { key: 'from', defaultValue: 'from', category: 'seo' },
    { key: 'genres', defaultValue: 'Genres', category: 'seo' },
    { key: 'station_additional_info', defaultValue: 'Listen free on Mega Radio. 60,000+ radio stations from 120+ countries.', category: 'seo' },
    { key: 'live_radio', defaultValue: 'live radio', category: 'seo' },
    { key: 'online_radio', defaultValue: 'online radio', category: 'seo' },
    { key: 'radio_streaming', defaultValue: 'radio streaming', category: 'seo' },
    { key: 'hero_worlds_best_radio', defaultValue: 'Mega Radio: Free Live Radio from 120 Countries', category: 'seo' },
    { key: 'hero_over_100_countries', defaultValue: '60,000+ radio stations from 120+ countries', category: 'seo' },
    { key: 'hero_listen_everywhere', defaultValue: 'Listen everywhere, anytime, for free', category: 'seo' },
    { key: 'popular_genres_title', defaultValue: 'Popular Radio Genres', category: 'seo' },
    { key: 'popular_countries_title', defaultValue: 'Radio Stations by Country', category: 'seo' },
    // nav_* are required by REQUIRED_HOMEPAGE_SEO_KEYS but were never created
    // here, so no language could ever pass hasCompleteSeoTranslations() and the
    // sitemap collapsed to /en only. In production the frontend source is absent
    // from the Docker image, so TranslationSyncService.scanForNewKeys cannot
    // create them either — they MUST be seeded here.
    { key: 'nav_genres', defaultValue: 'Genres', category: 'seo' },
    { key: 'nav_regions', defaultValue: 'Regions', category: 'seo' },
    { key: 'nav_stations', defaultValue: 'Stations', category: 'seo' },
    // Shared catalog SEO strings.
    { key: 'popular_stations', defaultValue: 'Popular Radio Stations', category: 'seo' },
    { key: 'faq_seo_intro', defaultValue: 'Mega Radio is your ultimate destination for discovering and streaming live radio stations from around the world. With over 60,000 free radio stations spanning 120+ countries, we deliver unlimited access to music, news, sports, and entertainment across every language and genre.', category: 'seo' },
    { key: 'faq_section_title', defaultValue: 'Frequently Asked Questions', category: 'seo' },
    // Genre-page FAQ — {GENRE} placeholder is replaced at render time.
    { key: 'faq_q_genre_listen', defaultValue: 'How do I listen to {GENRE} radio stations?', category: 'seo' },
    { key: 'faq_a_genre_listen', defaultValue: 'Select any {GENRE} station from the list above to start streaming instantly. No download or account required — just click and listen for free on any device.', category: 'seo' },
    { key: 'faq_q_genre_free', defaultValue: 'Are {GENRE} radio stations free?', category: 'seo' },
    { key: 'faq_a_genre_free', defaultValue: 'Yes. All radio stations on Mega Radio, including {GENRE} stations, are completely free to listen to with no subscription or registration required.', category: 'seo' },
    // Users / community page
    { key: 'users_page_intro', defaultValue: 'Join the Mega Radio community. Discover what other listeners are tuning in to, share your favourite radio stations, and explore personalised recommendations from 60,000+ live stations worldwide.', category: 'seo' },
    { key: 'users_page_features', defaultValue: 'Create a free account to save your favourite stations, follow other listeners, and get personalised radio suggestions based on your listening history. All community features are available at no cost.', category: 'seo' },
    // Search page enrichment
    { key: 'search_how_to', defaultValue: 'Type a station name, genre, city, or country into the search box to find matching radio stations from our library of 60,000+ stations worldwide. Results update instantly as you type.', category: 'seo' },
    { key: 'search_tips_title', defaultValue: 'Search Tips', category: 'seo' },
    { key: 'search_tip_name', defaultValue: 'Search by station name — for example "BBC Radio 1" or "RFI".', category: 'seo' },
    { key: 'search_tip_genre', defaultValue: 'Search by genre — for example "jazz", "classical", or "hip-hop".', category: 'seo' },
    { key: 'search_tip_country', defaultValue: 'Search by country or city — for example "Germany" or "Istanbul".', category: 'seo' },
    { key: 'search_tip_language', defaultValue: 'Search in your own language — station names and genres are available in dozens of languages.', category: 'seo' },
    { key: 'search_browse_title', defaultValue: 'Browse Without Searching', category: 'seo' },
    { key: 'search_browse_intro', defaultValue: 'Not sure what to search for? Browse our curated categories to discover great radio stations.', category: 'seo' },
  ];

  for (const item of seoKeys) {
    const existing = await findTranslationKey(item.key);
    if (!existing) {
      {
        const key = await pgLocalization().upsertKey(item, true);
        await pgLocalization().upsertTranslation({ keyId: key._id, language: 'en', value: item.defaultValue, isCompleted: true }, true);
        continue;
      }

    }
  }
}
