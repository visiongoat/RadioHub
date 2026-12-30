# MegaRadio web sayfaları ve istasyon adresleri

30 Aralık 2026 tarihli salt okunur PostgreSQL denetimi 53.210 istasyon buldu. Boş veya birden fazla kayıtta geçen güncel slug yoktu. 160 adreste eski uzun kimlik vardı. Bu sürüm adresleri topluca değiştirmez ve arama motorlarına bildirim göndermez.

Güncel kayıtla çakışan 238 geçmiş adreste güncel kayıt önceliklidir. Güncel sahibi bulunmayan 54 eski adresi 97 istasyon paylaşıyor. Birden fazla eşleşmede ilk sonuç seçilmez. 25 yönlendirme hedefine ulaşılamıyor. Katalogdaki bu kayıtlar zaten noindex durumunda. Dört tek harfli slug dizin sayfalarına ayrılmış olduğu için oynatıcıya giderken mevcut istasyon kimliği kullanılır. Yönetim ekranındaki sayaçlar istasyon sayar.

## Adres kararı

`/tr/istasyon/kral-fm` örneğinde ilk bölüm içerik dilini, ikinci bölüm sayfa türünü, son bölüm istasyonu belirtir. Aynı istasyonun İngilizce adresi `/en/station/kral-fm` olur. `/tr/kral-fm` için yeni bir kısa yol tanımlanmadı. Dil seçimi, ziyaretçinin konumu ve yayıncının ülkesi birbirinden bağımsızdır.

- Mevcut slug ve geçmiş bağlantılar korunur. İstasyonun adı, dinlenme sayısı veya ülke filtresi değiştiğinde adres yeniden üretilmez.
- Yeni istasyon için önce okunabilir ad denenir. Çakışmada yayıncının iki harfli ülke kodu, ardından varsa şehir veya bölge ve gerektiğinde kısa bir sıra numarası eklenir. Bir adresin daha önce tahsis edilmiş olması önceliklidir. Aynı adın tek başına iki yayının aynı olduğuna kanıt sayılması hatalı olur.
- İstasyon, saklı eski adres, birleştirme kaydı, kimlik, yönlendirme hedefi, tür ve kullanıcı adları kontrol edilir. Yeni kayıt ve eksik adres tamiri aynı işlem kilidini kullanır. Katalog geri yüklemesindeki açık null korunur.
- Adresi eksik bir istasyonda web istemcisi bilinen kayıt kimliğini kullanır. Okuma isteği yeni adres oluşturmaz.

## İstasyon verisi ve dil

İstasyon başına şablon oluşturmak gerekmez. PostgreSQL'deki `stations` tablosu ad, ülke kodu, mevcut adres ve dile göre açıklamaların kaynağıdır. Örneğin `Kral FM (İstanbul, Türkiye) — Canlı Dinle` başlığında uygun bölge adı ve ülke, katalogdaki kaydı ayırt eder. Sayfadaki dil veya ülke seçimi yayıncının ülkesini değiştirmez. Başlıkta kullanılan ayırıcı adresin parçası olmaz.

Açıklamada öncelik ilgili dildeki `descriptions[lang].meta` kaydındadır. Eksikse `full` metninden kısa bir bölüm veya o dile ait istasyon şablonu kullanılır. Yerel uzun metin farklıysa İngilizce özetin birebir kopyası yerine bu metin seçilir. Bilgi sayfası olarak işaretlenen yayınlarda dinleme vaadi gösterilmez. Önceden onaylanmış `seo_metadata` metinleri korunur. Yayımlanmış sayfa şablonu bu metinleri değişkenlerle kullanabilir. Ülke kapsamı dil genelinden önce gelir.

14 dilde şablon bulunması tüm istasyonlar için 14 dizine eklenebilir URL anlamına gelmez. Dil uygunluğu ve istasyonun durumu ayrı değerlendirilir. Yönlenen sürümler kendi dil alternatiflerini ilan etmez. `x-default` ayrı bir dil sayılmaz. `index, follow` taramaya izin verir. Google'ın sayfayı dizine ekleyip eklemediği bu ekrandan öğrenilemez.

## Yönetim

Push Campaigns altındaki **Pages & SEO** iki çalışma ekranı açar.

1. **Pages** ekranında sayfa türünü ve dili seç. İstasyon sayfası için varsayılan tüm yayıncı ülkeleridir. Bir ülke seçerek o dil içinde ayrı metin yazılabilir. Örneğin Türkçe ve AT, Türkçe okunan Avusturya radyolarını kapsar.
2. **Edit JSON** ile başlık, açıklama, anahtar kelimeler, Open Graph ve Twitter alanlarını düzenle. `{{title}}` ve `{{description}}` mevcut yerelleştirilmiş metni kullanır. Sosyal alanlarda aynı değişkenler yeni başlık ve açıklamayı alır. Özel paylaşım görseli için ilgili nesneye HTTPS adresli `image` eklenebilir.
3. **Preview** ile örnek bir istasyon seç veya istenen yol parçalarını gir. **Current page** seçilen kaydın geçerli sonucunu getirir. **Preview draft** ve **Show current page** ile taslağı karşılaştır. Önizleme sunucunun gerçek sayfa üretiminden geçer. Taslak yanıtı genel önbelleğe yazılmaz. Canonical, robots, dil bağlantıları ve yönlendirme bilgisi mevcut kurallardan gelir.
4. **Save draft** yalnızca taslağı saklar. **Publish** kaydedilmiş sürümü ayrı onayla uygular. Başka bir editör arada kaydetmişse sunucu 409 döndürür. **Discard draft** yalnızca taslağı, **Restore default** o kapsamdaki yayımlanmış şablonu ve taslağı kaldırır. Önce ülke ve dil, sonra genel dil, sonra mevcut sayfa metni kullanılır. Geçmiş `admin_setting_history` içinde tutulur.
5. **Station URLs** ad, adres veya eski adresle arama yapar. İstasyon adına tıklandığında geçerli SEO önizlemesi açılır. Göz simgesi kayıt ayrıntılarını ve dil yollarını gösterir. Uzun kimlik, eksik adres veya çakışma durumunda öneri o anki uygunluğa göre hesaplanır. Adres rezerve edilmez. Bu rapor Google dizin durumunu ölçmez.

Şablon yayımlamak, kayıtlı bir radyoyu indekse açmaz ve mevcut erişilebilirlik, bilgi sayfası veya yönlendirme kararlarını kaldırmaz. Yönetici kayıtları `admin_settings` içinde `page-seo:<sayfa>:<dil>:<ülke veya global>` anahtarını kullanır. Mevcut `seo_metadata` ve yol çevirileri silinmedi.

## Eski araçlar ve bağlantılar

`/en/search` ve `/en/recommendations` dahil kaldırılan sayfaların dil karşılıkları `410 Gone` döner. Üst menü araması, oynatıcı önerileri, mobil API'ler ve aynı kelimeleri içeren istasyon bağlantıları bağımsızdır. Eşleşen etiketler tür sayfasını, diğerleri site içi aramayı açar. Eski düzenleme araçlarının bağlantıları ve toplu değişiklikler için kullanılan yazma yolları devre dışıdır. Kayıt geçmişi ve gerekli okuma işlemleri korunur.

Yayımlama ve varsayılana dönme işlemleri PostgreSQL işlemi tamamlandığında `megaradio_page_published` bildirimi üretir. Web süreci mevcut koordinasyon havuzundan bir bağlantı kullanır. Yayın bildirimi ve bağlantı yenilenmesi HTML ve sayfa verisi önbelleğini temizler. Taslak kaydetmek bu bildirimi göndermez. Bu mekanizma içerik üretmez ve istasyon kayıtlarını değiştirmez.

## Canlıya geçişten önce

- Dağıtım dalı ve uygulanmış migration numaralarıyla 0108 dosyasını karşılaştır. Aşağıdaki sorgular yalnızca okur. Sonuçta çakışma varsa kayıtların gerçek sahipliğini incele. Migration aynı adresi taşıyan satırların birini kendiliğinden seçmez.
- Geçmiş adresleri düzeltmeden önce tam URL envanterini ve istasyon kimliklerini sakla. Her gerçek değişiklik için eski bağlantının doğru istasyona tek 301 ile ulaşmasını ve yeni adresin aynı istasyonu döndürmesini 14 dilde denetle. Silinmiş, birleşmiş veya dışlanmış kayıtlar için mevcut 404, 410 ve noindex davranışlarını kontrol et.
- Çoklu sunucu ortamında HTML ve sayfa önbelleklerinin yenilenmesini ve CDN üzerindeki sonucu ayrıca sınayarak doğrula. PostgreSQL bağlantısının oturum boyunca `LISTEN` desteklediğini doğrula. CDN tarafında ayrıca önbellek süresini ve gerekirse temizleme adımını kontrol et.
- Ayrı dil uygunluğu incelemesinde eksik çevirileri, İngilizceye dönen bağlantıları, karşılıklı hreflang eşleşmesini ve canonical hedeflerini ölç. Ardından site haritaları planlanabilir.

```sql
SELECT slug, count(*) AS records
FROM stations
WHERE nullif(slug, '') IS NOT NULL
GROUP BY slug HAVING count(*) > 1;

WITH names AS (
  SELECT id, slug AS address FROM stations
  UNION ALL
  SELECT id, unnest(slug_aliases) FROM stations
)
SELECT address, count(DISTINCT id) AS owners
FROM names WHERE nullif(address, '') IS NOT NULL
GROUP BY address HAVING count(DISTINCT id) > 1;

SELECT count(*) AS total,
       count(*) FILTER (WHERE nullif(slug, '') IS NULL) AS missing,
       count(*) FILTER (WHERE slug ~* '(^|-)[0-9a-f]{24}$') AS long_id,
       count(*) FILTER (WHERE nullif(redirect_to_slug,'') IS NOT NULL) AS redirects
FROM stations;
```

[Esin alınan eSIMfo sayfa sözleşmesi](https://github.com/esimfo-platform/esimfo/blob/fbe35744a739f14a17b29c499e41da76efc4ba47/packages/contracts/src/pages.ts) ve [Google'ın yerelleştirilmiş sayfa yönergeleri](https://developers.google.com/search/docs/specialty/international/localized-versions) bu yapının referanslarıdır.

[Google başlık kılavuzu](https://developers.google.com/search/docs/appearance/title-link), [programatik açıklamalar](https://developers.google.com/search/docs/appearance/snippet), [canonical seçimi](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls), [HTTP durumları](https://developers.google.com/search/docs/crawling-indexing/http-network-errors) ve [Open Graph protokolü](https://ogp.me/) ile karşılaştırıldı.
