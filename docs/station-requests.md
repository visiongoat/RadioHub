# Radyo başvurularını inceleme

`/admin/station-requests` ekranında karar başvuruya kaydedilir. Kabul edilen başvuru istasyonda düzenleme yetkisi vermez. Katalog işlemini ayrıca yönetici yapar.

## Başvuru geldiğinde

1. Başvuru numarasını, istasyon kimliğini ve başvuru anındaki web adresini incele. **Manage station** bağlantısından güncel kaydı karşılaştır. Eşleşme yoksa aynı isimli başka bir radyoda işlem yapma.
2. **Sahiplik, bilgi güncelleme ve kaldırma** için e-posta kodu yalnızca posta kutusuna erişimi gösterir. Radyonun kendi sitesinde veya yayıncının resmî kaydında bağımsız olarak bulduğun iletişim kanalından kişinin rolünü ve talebin kapsamını teyit et. Alan adı eşleşmesi tek başına yeterli değildir. Çelişen sahiplik başvurularında mevcut yetkiyi ayrıca incele.
3. **Hak ihlali** bildirimini sahiplik belgesi veya kod beklemeden değerlendir. Alt menüdeki **Hak ihlali bildir** düğmesi istasyon sayfasında ilgili radyoyu seçer. Başka bir içerik için bağlantı girilebilir. Adresi güvenilir sayma. İtiraz edilen içerik, bağlantı, varsa yayın zamanı ve gerekçeyi incele. Acil veya belirsiz durumları sorumlu kişiye ve gerektiğinde hukuk danışmanına ilet. Bildirenin kişisel bilgilerini yayıncıyla paylaşma.
4. İnceleme sürüyorsa **In review** durumunda kal. Karar notuna kontrol edilen kaynağı, tarihi, kapsamı ve gerekçeyi yaz. Şifre, doğrulama kodu veya kimlik belgesi kaydetme.

## Sonucu doğrulama

- Güncelleme veya kaldırmada katalog işlemini başvuru numarasıyla ilişkilendir. Kararı ve gerçekleşen işlemi ayrı ayrı kaydet. Katalog değişmediyse bildirimde işlemin tamamlandığını söyleme.
- Kaldırmada silme kaydını, engel listesini ve sonraki senkronizasyonu kontrol et. Farklı yayın URL’lerini, olası kopyaları, doğrudan istasyon bağlantısını, web ve mobil aramayı denetle. Ortak bir URL başka istasyonları etkileyebilir.
- **Verify removal and notify** ile katalogdan kaldırmayı kaydet. Sunucu aynı istasyon kimliğinin artık bulunmadığını ve başvuru sonrasında engel kaydı açıldığını kontrol eder. Birleştirme kaydı yeterli değildir. Başarı halinde panelde işlem tarihi, engel kaydı ve doğrulayan yönetici görünür. Başvurana ayrı bir kaldırma mesajı gider. Bu işlem kendi başına istasyon silmez.
- **Internal note** ekip içinde kalır. **Reason sent to applicant** alanına başvuranın dilinde kısa gerekçe yaz. Özel verileri paylaşma. Alındı, karar ve kaldırma mesajlarını **Applicant emails** altında izle. Sağlayıcının kabulü, kişinin posta kutusuna teslimi garanti etmez. Beş başarısız denemeden sonra sağlayıcının kayıtlarını kontrol et. **Contact** gerekirse elle yazmak için e-posta uygulamasını açar.
- Karar mesajı kullanıcıyı iletişim formuna yönlendirir. İtirazları **Feedback** ekranında başvuru numarasıyla eşleştir. İtiraz gerekçesini ayrıca incele. Başvuru numarasını yetki kanıtı sayma.

## Yayın öncesi

- `0093_station_requests.sql` ve `0094_station_request_followup.sql` geçişlerini ve yönetici erişimini kontrol et. Ortak `SESSION_SECRET` ve e-posta sağlayıcısını doğrula. Kodun ulaşmasını, süre aşımını ve yeniden gönderimi kurumun test adresiyle dene. `RESEND_API_KEY` tanımlı değilse bildirimler kuyrukta bekler. Önceden sonuçlanmış başvurulara geçmiş mesajlar üretilmez.
- Hak bildiriminin sahip olmayanlarca da bulunabildiğini, başvuru kuyruğunu kimin izleyeceğini ve başvuru verilerinin saklama süresini netleştir. Alındı, sonuç, itiraz ve katalog işleminin takibini dene.
- Yayın, logo ve içerik izinlerini ayrıca değerlendir. Bir başvuru bulunmaması izin belgesi değildir.
