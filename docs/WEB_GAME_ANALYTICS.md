# Web oyunlarını ölçme

GA4 etkinlik raporunda etkinlik adına göre filtreleyin. Oyuncu sayısı için **Toplam kullanıcı sayısı** sütununu kullanın. **Etkinlik sayısı** her oyuncu için ayrı ayrı sayılır. Bir elde üç web oyuncusu varsa aynı el için üç başlangıç görülebilir.

| Etkinlik | Sayıldığı an |
| --- | --- |
| `game_start` | Sunucu oyuncunun aktif eldeki koltuğunu doğruladığında. Kuyruk, lobi, sayfa yenileme ve yeniden bağlantı sayılmaz. |
| `game_multiplayer` | Oyuncuyla birlikte aynı elde en az iki insan bağlı olduğunda. Elde bir kez sayılır. |
| `game_spectate` | İzleyici masayı açtığında. Oyuncu olarak katılırsa ayrıca başlangıç sayılır. |
| `game_end` | Oyuncunun el sonucu belli olduğunda. Yeniden bağlanıp başlangıç zamanı bilinmiyorsa süre gönderilmez. |

Etkinlik kapsamındaki boyutlar `game_name` (classic, 101, canak, frekans), `game_mode` (public, league, friends), `player_type` (member, guest) ve bitişte `game_result` (win, loss, draw). Sayısal değerler `human_players` ve `duration_seconds`. İzleyici etkinliği yalnızca oyunu ve ekranı belirtir.

Oyun ölçümleri analiz iznine bağlıdır. Mesaj, oyuncu adı, hesap ve masa kimliği bu parametrelerde yer almaz. Yönetim panelindeki oyun sayıları ise sunucu kayıtlarına dayanır ve mobil oyuncuları da kapsar. İki raporun eşit olması beklenmez.
