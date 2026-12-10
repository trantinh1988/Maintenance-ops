"""Thiệp chúc mừng cá nhân (người dùng chốt 2026-12-04) — tab «Thiệp chúc mừng» trong trang Sự kiện.

- 4 loại: sinh nhật (`date_of_birth`), kỷ niệm năm làm việc + chào mừng nhân viên mới (`contract_start_date` =
  ngày vào làm — hồ sơ chưa có trường ngày vào làm riêng), tuyên dương / khen thưởng (người quản lý lập).
- Người nhận = hồ sơ nhân viên đang làm (`people.staff_profiles`); **chỉ gửi riêng cho chính người đó** qua kênh
  bot của họ (Telegram / Zalo, `messaging.channel_of`). Không gửi nhóm, không cần duyệt (người dùng chốt).
- Mỗi loại: bật / tắt, giờ gửi riêng (`send_time`), mẫu (`template` = mã mẫu hoặc 'random'), lời chúc mặc định
  (chèn {ten}, {ten_goi}, {so_nam}, {cong_ty}). Mặc định mọi loại tự động TẮT — bật ở tab Cài đặt.
- Thiệp tự động là «ảo» (`upcoming`) tới khi: tới giờ gửi (`run_due` tạo dòng rồi gửi) hoặc người quản lý sửa /
  bỏ qua trước (`save_override` tạo dòng). `auto_key` = loại:hồ sơ:ngày → một dịp một thiệp. Chỉ gửi trong
  đúng ngày dịp (máy chủ tắt cả ngày thì bỏ qua, không gửi bù hôm sau). 29/2 → 28/2 năm không nhuận.
- **Thiệp lập tay** (đợt 2, người dùng chốt 2026-12-04 — nút «Tạo thiệp» chung cho 4 loại, `create_card`): chọn loại,
  nhân viên, ngày dịp, giờ gửi (trống = giờ gửi của loại) hoặc gửi ngay. `repeat_yearly` = gửi xong tự lập thiệp cùng
  ngày năm sau (`_schedule_next`, số năm +1; mặc định bật cho sinh nhật / kỷ niệm, chào mừng không lặp) → chỉ lập một
  lần. Thiệp lập tay cùng loại + người + ngày thay thiệp tự động của dịp đó (không gửi trùng) và luôn gửi, kể cả khi
  loại thiệp đang tắt. Danh sách thiệp đã lập: `manual_cards` (mọi ngày, lọc theo loại).
- **Ngân hàng lời chúc**: `WISHES` (gợi ý có sẵn) + lời chúc riêng của công ty ở Cài đặt (`types[kind]['wishes']`).
- Ảnh dựng lúc gửi (`greeting_render`), lưu trong CSDL. Telegram = sendPhoto multipart; Zalo = link ảnh có chữ ký
  (`signed_media.greeting_url`) + chú thích chữ thường, không gửi được ảnh thì gửi chữ.
- **Riêng tư ngày sinh**: thiệp sinh nhật (lịch sắp gửi, lịch sử) chỉ hiện cho người xem được trường hồ sơ riêng
  tư (`can_see_birthdays`: admin / Xem Nhân viên / Xem Chấm công — như UserSerializer.HR_PRIVATE_FIELDS).
- `run_due` chạy trong `telegram_tick` (mỗi phút). Nhận việc bằng update scheduled → sending (không gửi trùng).
"""
import hashlib
import logging
import random
import re
from datetime import date, datetime, time as dtime, timedelta

from django.db import connection, transaction
from django.utils import timezone

from . import greeting_render as gr

logger = logging.getLogger(__name__)

KINDS = ('birthday', 'anniversary', 'welcome', 'commend')
AUTO_KINDS = ('birthday', 'anniversary', 'welcome')
KIND_LABELS = {
    'birthday': 'Sinh nhật', 'anniversary': 'Kỷ niệm năm làm việc',
    'welcome': 'Chào mừng nhân viên mới', 'commend': 'Tuyên dương / khen thưởng',
}
KIND_ICONS = {'birthday': '🎂', 'anniversary': '🏅', 'welcome': '👋', 'commend': '🏆'}
DEFAULT_TYPES = {
    'birthday': {
        'enabled': False, 'send_time': '08:00', 'template': 'random',
        'eyebrow': 'Thân gửi', 'headline': 'Chúc mừng sinh nhật',
        'message': 'Chúc {ten_goi} tuổi mới thật nhiều sức khỏe, niềm vui và thành công. '
                   'Cảm ơn bạn đã luôn đồng hành cùng {cong_ty}!',
    },
    'anniversary': {
        'enabled': False, 'send_time': '09:00', 'template': 'random',
        'eyebrow': 'Kỷ niệm', 'headline': 'đồng hành cùng {cong_ty}',
        'message': 'Cảm ơn {ten_goi} vì {so_nam} năm tận tâm và bền bỉ. '
                   'Chúc bạn luôn vững vàng trên chặng đường tiếp theo!',
    },
    'welcome': {
        'enabled': False, 'send_time': '08:00', 'template': 'random',
        'eyebrow': 'Chào mừng', 'headline': 'Thành viên mới của {cong_ty}',
        'message': 'Rất vui được chào đón {ten_goi}! Chúc bạn những ngày đầu thật thuận lợi '
                   'và nhiều trải nghiệm thú vị.',
    },
    'commend': {
        'enabled': True, 'send_time': '09:00', 'template': 'random',
        'eyebrow': 'Tuyên dương', 'headline': '',
        'message': 'Ghi nhận tinh thần trách nhiệm và những đóng góp của {ten_goi}. Xin cảm ơn và chúc mừng!',
    },
}
for _cfg in DEFAULT_TYPES.values():
    _cfg['wishes'] = []
WISHES = {
    'birthday': [
        'Chúc {ten_goi} tuổi mới thật nhiều sức khỏe, niềm vui và thành công. Cảm ơn bạn đã luôn đồng hành cùng {cong_ty}!',
        'Sinh nhật vui vẻ {ten_goi}! Chúc bạn một năm mới rực rỡ, gia đình hạnh phúc và công việc thuận buồm xuôi gió.',
        'Chúc mừng sinh nhật {ten_goi}! Mong tuổi mới mang đến cho bạn thật nhiều niềm vui, sức khỏe dồi dào và những trải nghiệm đáng nhớ.',
        'Tuổi mới, thành công mới! Chúc {ten_goi} luôn giữ nhiệt huyết, nụ cười và đạt được mọi mục tiêu đã đặt ra.',
        'Cả đội {cong_ty} chúc {ten_goi} một sinh nhật thật ấm áp bên những người thân yêu. Cảm ơn bạn vì những đóng góp mỗi ngày!',
        'Chúc {ten_goi} sinh nhật an lành — vạn sự như ý, sức khỏe dồi dào, an toàn trên mọi công trình.',
        'Một tuổi mới thật nhiều may mắn, bình an và hạnh phúc. Happy birthday, {ten_goi}!',
        'Chúc {ten_goi} luôn khỏe mạnh, vui tươi và tiếp tục là người đồng đội tuyệt vời của {cong_ty}.',
        'Chúc mừng sinh nhật {ten_goi}! Chúc bạn tuổi mới bình an, mọi việc hanh thông và luôn được yêu thương.',
        'Thêm một tuổi, thêm nhiều trải nghiệm quý giá. Chúc {ten_goi} luôn vững vàng, tự tin và hạnh phúc!',
        'Chúc {ten_goi} một ngày sinh nhật thật trọn vẹn — nhiều tiếng cười, nhiều lời chúc và thật nhiều quà!',
        '{cong_ty} chúc {ten_goi} tuổi mới sức khỏe dồi dào, tinh thần phơi phới và gặt hái thêm nhiều thành công.',
        'Mừng sinh nhật {ten_goi}! Cảm ơn bạn đã mang đến năng lượng tích cực cho cả đội mỗi ngày.',
        'Chúc {ten_goi} tuổi mới vạn sự như ý, gia đình êm ấm, công việc ngày càng thăng tiến.',
        'Sinh nhật vui vẻ nhé {ten_goi}! Mong mọi dự định trong năm tới của bạn đều thành hiện thực.',
        'Chúc {ten_goi} luôn giữ được sự nhiệt tình, chu đáo và nụ cười rạng rỡ như ngày hôm nay.',
        'Tuổi mới chúc {ten_goi} thêm khỏe, thêm vui, thêm may mắn và luôn bình an trên mọi chặng đường.',
        'Chúc mừng sinh nhật người đồng đội đáng tin cậy {ten_goi}! Chúc bạn một năm thật nhiều niềm vui và thành tựu mới.',
        'Chúc {ten_goi} sinh nhật hạnh phúc bên gia đình và những người thân yêu. {cong_ty} luôn trân trọng bạn!',
        'Một năm mới của cuộc đời bắt đầu — chúc {ten_goi} luôn mạnh mẽ, lạc quan và thành công rực rỡ.',
        'Chúc {ten_goi} tuổi mới tràn đầy năng lượng, sáng tạo không ngừng và luôn tìm thấy niềm vui trong công việc.',
        'Happy birthday {ten_goi}! Chúc bạn sức khỏe như ý, tiền vào như nước và hạnh phúc ngập tràn.',
        'Cả {cong_ty} gửi đến {ten_goi} lời chúc sinh nhật ấm áp nhất. Chúc bạn luôn an toàn và vui vẻ!',
        'Chúc {ten_goi} tuổi mới học thêm nhiều điều hay, chinh phục thêm nhiều thử thách và luôn tự hào về bản thân.',
        'Sinh nhật là dịp để nói lời cảm ơn — cảm ơn {ten_goi} vì sự tận tâm và tinh thần đồng đội tuyệt vời.',
        'Chúc {ten_goi} một tuổi mới an yên, khỏe mạnh, mọi điều tốt đẹp nhất sẽ luôn đến với bạn.',
        'Chúc mừng sinh nhật {ten_goi}! Mong bạn luôn có đủ niềm vui để cười, đủ sức khỏe để làm và đủ yêu thương để hạnh phúc.',
        'Chúc {ten_goi} tuổi mới vững tay nghề, sáng tầm nhìn, công việc thuận lợi và gia đình viên mãn.',
        'Mừng ngày đặc biệt của {ten_goi}! Chúc bạn luôn tỏa sáng và là nguồn cảm hứng cho mọi người xung quanh.',
        'Chúc {ten_goi} sinh nhật thật vui, một năm mới bình an, may mắn và thành công cùng {cong_ty}.',
    ],
    'anniversary': [
        'Cảm ơn {ten_goi} vì {so_nam} năm tận tâm và bền bỉ. Chúc bạn luôn vững vàng trên chặng đường tiếp theo!',
        '{so_nam} năm đồng hành — cảm ơn {ten_goi} đã cùng {cong_ty} vượt qua bao công trình, thử thách và thành công.',
        'Chúc mừng {ten_goi} tròn {so_nam} năm gắn bó! Sự tận tụy của bạn là một phần quan trọng làm nên {cong_ty} hôm nay.',
        'Hành trình {so_nam} năm của {ten_goi} là niềm tự hào của cả đội. Chúc bạn sức khỏe và thêm nhiều cột mốc mới!',
        'Cảm ơn {ten_goi} vì {so_nam} năm làm việc trách nhiệm, an toàn và tận tâm. Chúc bạn luôn hạnh phúc và thành công.',
        'Tròn {so_nam} năm cùng {cong_ty} — chúc {ten_goi} giữ mãi nhiệt huyết và tiếp tục phát triển trên chặng đường mới.',
        '{so_nam} năm — một chặng đường đáng tự hào. Cảm ơn {ten_goi} vì đã luôn là chỗ dựa tin cậy của cả đội!',
        'Chúc mừng {ten_goi} kỷ niệm {so_nam} năm gắn bó với {cong_ty}. Chúc bạn sức khỏe, hạnh phúc và thành công hơn nữa.',
        'Cảm ơn {ten_goi} vì {so_nam} năm đã cống hiến không ngừng nghỉ. {cong_ty} trân trọng từng đóng góp của bạn.',
        'Mỗi năm đồng hành là một dấu ấn. Chúc mừng {ten_goi} tròn {so_nam} năm — chúc bạn tiếp tục viết thêm những trang mới thật đẹp!',
        '{so_nam} năm qua, {ten_goi} đã cùng {cong_ty} lớn lên từng ngày. Cảm ơn bạn và chúc bạn luôn vững bước!',
        'Chúc mừng cột mốc {so_nam} năm của {ten_goi}! Cảm ơn bạn vì sự kiên trì, trách nhiệm và tinh thần đồng đội.',
        'Tròn {so_nam} năm làm việc — chúc {ten_goi} luôn giữ ngọn lửa đam mê và gặt hái thêm nhiều thành quả mới.',
        'Cảm ơn {ten_goi} đã gắn bó {so_nam} năm, cùng đội vượt qua bao công trình khó và mang lại sự hài lòng cho khách hàng.',
        '{cong_ty} xin gửi lời cảm ơn chân thành đến {ten_goi} nhân dịp {so_nam} năm đồng hành. Chúc bạn và gia đình luôn bình an.',
        'Chúc mừng {ten_goi} — {so_nam} năm kinh nghiệm, {so_nam} năm tận tụy. Bạn là niềm tự hào của chúng tôi!',
        'Hành trình {so_nam} năm cùng nhau thật ý nghĩa. Chúc {ten_goi} thêm nhiều sức khỏe để cùng {cong_ty} đi xa hơn nữa.',
        'Cảm ơn {ten_goi} vì {so_nam} năm luôn đặt an toàn và chất lượng lên hàng đầu. Chúc bạn một năm mới làm việc thật hứng khởi!',
        'Kỷ niệm {so_nam} năm gắn bó — cảm ơn {ten_goi} vì đã luôn sẵn sàng hỗ trợ đồng nghiệp và truyền kinh nghiệm cho thế hệ sau.',
        'Chúc mừng {ten_goi} tròn {so_nam} năm! Mong rằng những năm tiếp theo sẽ còn nhiều thành công và niềm vui hơn nữa.',
        '{so_nam} năm không phải là con số nhỏ. Cảm ơn {ten_goi} vì đã chọn đồng hành cùng {cong_ty} suốt chặng đường ấy.',
        'Chúc {ten_goi} nhân dịp {so_nam} năm làm việc: sức khỏe dồi dào, công việc thăng tiến và gia đình hạnh phúc.',
        'Sự bền bỉ suốt {so_nam} năm của {ten_goi} là tấm gương cho cả đội. Xin cảm ơn và chúc mừng bạn!',
        'Cảm ơn {ten_goi} vì {so_nam} năm cùng chia sẻ khó khăn, cùng vui niềm vui thành công với {cong_ty}.',
        'Tròn {so_nam} năm — chúc {ten_goi} tiếp tục phát huy thế mạnh, chinh phục thêm nhiều thử thách mới.',
        'Chúc mừng kỷ niệm {so_nam} năm của {ten_goi}! {cong_ty} mong được tiếp tục đồng hành cùng bạn thật lâu dài.',
        'Cảm ơn {ten_goi} vì {so_nam} năm làm việc tận tâm, chu đáo với từng công trình và từng khách hàng.',
        '{so_nam} năm đồng hành, {so_nam} năm tin tưởng. Chúc {ten_goi} luôn vui khỏe và thành công trên chặng đường tiếp theo.',
        'Chúc mừng {ten_goi} — cảm ơn bạn vì {so_nam} năm đã góp sức xây dựng {cong_ty} ngày càng vững mạnh.',
        'Mừng {so_nam} năm gắn bó của {ten_goi}! Chúc bạn giữ mãi sự nhiệt tình và tinh thần trách nhiệm đáng quý.',
    ],
    'welcome': [
        'Rất vui được chào đón {ten_goi}! Chúc bạn những ngày đầu thật thuận lợi và nhiều trải nghiệm thú vị.',
        'Chào mừng {ten_goi} gia nhập đại gia đình {cong_ty}! Chúc bạn nhanh chóng hòa nhập và phát huy tốt thế mạnh của mình.',
        'Chào mừng {ten_goi}! Cả đội luôn sẵn sàng hỗ trợ — đừng ngại hỏi bất cứ điều gì nhé.',
        'Hôm nay {cong_ty} có thêm một thành viên mới. Chào mừng {ten_goi} — chúc bạn một khởi đầu thật suôn sẻ!',
        'Chúc {ten_goi} có một hành trình mới đầy hứng khởi, an toàn và thành công cùng {cong_ty}.',
        'Chào mừng {ten_goi}! Mong bạn sẽ tìm thấy niềm vui trong công việc và những người đồng nghiệp tuyệt vời tại đây.',
        'Chào mừng {ten_goi} đến với {cong_ty}! Chúc bạn một hành trình mới nhiều cơ hội học hỏi và phát triển.',
        'Rất vui khi có {ten_goi} trong đội ngũ. Chúc bạn sớm làm quen công việc và có những ngày làm việc thật vui!',
        '{cong_ty} chào đón {ten_goi}! Hy vọng đây sẽ là khởi đầu của một chặng đường gắn bó và thành công.',
        'Chào mừng {ten_goi} — người đồng đội mới! Chúc bạn luôn tự tin, an toàn và hoàn thành tốt mọi nhiệm vụ.',
        'Chào mừng {ten_goi}! Cả đội rất mong được làm việc cùng bạn và cùng nhau tạo nên nhiều công trình chất lượng.',
        'Chào bạn {ten_goi}! Chúc bạn có những ngày đầu thật suôn sẻ, nhiều niềm vui và nhiều người bạn mới.',
        'Một thành viên mới, một nguồn năng lượng mới. Chào mừng {ten_goi} gia nhập {cong_ty}!',
        'Chào mừng {ten_goi}! Mong bạn sẽ phát huy hết khả năng và cùng {cong_ty} chinh phục những mục tiêu lớn.',
        'Chúc {ten_goi} nhanh chóng hòa nhập, tìm thấy niềm đam mê trong công việc và cảm thấy như ở nhà tại {cong_ty}.',
        'Chào mừng {ten_goi}! Có gì chưa rõ cứ hỏi nhé — ở đây mọi người luôn sẵn lòng giúp đỡ nhau.',
        'Chào mừng {ten_goi} đến với gia đình {cong_ty}. Chúc bạn khởi đầu thuận lợi và gặt hái nhiều thành công!',
        'Rất hân hạnh chào đón {ten_goi}. Chúc bạn có một hành trình đầy cảm hứng và nhiều trải nghiệm đáng nhớ.',
        'Chào mừng {ten_goi}! Chúc bạn luôn mạnh khỏe, làm việc an toàn và ngày càng tiến bộ cùng đội.',
        '{cong_ty} rất vui có thêm {ten_goi}. Mong rằng bạn sẽ yêu công việc mới và những người đồng nghiệp mới!',
        'Chào mừng {ten_goi}! Chúc bạn sớm trở thành mảnh ghép quan trọng của đội và cùng nhau phát triển.',
        'Chào mừng thành viên mới {ten_goi}! Chúc bạn tự tin thể hiện bản thân và tìm thấy nhiều cơ hội thăng tiến.',
        'Chúc {ten_goi} những ngày đầu tiên tại {cong_ty} thật ý nghĩa, nhẹ nhàng và đầy hứng khởi.',
        'Chào mừng {ten_goi}! Cùng nhau học hỏi, cùng nhau làm tốt, cùng nhau thành công nhé!',
        'Chào mừng {ten_goi} lên đường cùng {cong_ty}. Chúc bạn vững tay nghề, vui với nghề và gắn bó lâu dài.',
        'Thật vui được chào đón {ten_goi}! Hy vọng bạn sẽ có nhiều kỷ niệm đẹp và thành tựu tại đây.',
        'Chào mừng {ten_goi}! Chúc bạn một khởi đầu thật tốt, một chặng đường thật dài và thật nhiều niềm vui.',
        'Chào mừng {ten_goi} — chúc bạn luôn giữ nhiệt huyết của ngày đầu tiên trong suốt hành trình cùng {cong_ty}.',
        'Cả đội chào đón {ten_goi} bằng tất cả sự hào hứng. Chúc bạn làm việc vui vẻ và thành công!',
        'Chào mừng {ten_goi}! Mong rằng {cong_ty} sẽ là nơi bạn phát triển sự nghiệp và gắn bó lâu dài.',
    ],
    'commend': [
        'Ghi nhận tinh thần trách nhiệm và những đóng góp của {ten_goi}. Xin cảm ơn và chúc mừng!',
        'Cảm ơn {ten_goi} đã hoàn thành xuất sắc nhiệm vụ. Sự tận tâm của bạn là tấm gương cho cả đội!',
        'Chúc mừng {ten_goi}! Kết quả hôm nay là thành quả của sự nỗ lực và chuyên nghiệp — {cong_ty} rất tự hào về bạn.',
        'Ghi nhận {ten_goi} đã xử lý công việc nhanh chóng, an toàn và chu đáo, được khách hàng đánh giá cao. Xin cảm ơn!',
        'Cảm ơn {ten_goi} vì tinh thần sẵn sàng hỗ trợ đồng đội và luôn đặt chất lượng lên hàng đầu.',
        'Xin chúc mừng {ten_goi} với thành tích đáng tự hào. Mong bạn tiếp tục giữ vững phong độ!',
        'Tuyên dương {ten_goi} vì tinh thần làm việc tận tụy và kết quả vượt mong đợi. Cảm ơn bạn rất nhiều!',
        'Cảm ơn {ten_goi} đã không ngại khó, không ngại khổ để hoàn thành công việc đúng hạn. Bạn thật tuyệt vời!',
        '{cong_ty} ghi nhận và đánh giá cao những nỗ lực của {ten_goi}. Chúc mừng bạn và mong bạn tiếp tục phát huy!',
        'Chúc mừng {ten_goi}! Sự chuyên nghiệp và chu đáo của bạn đã để lại ấn tượng tốt với khách hàng.',
        'Ghi nhận {ten_goi} đã xử lý sự cố nhanh chóng, dứt điểm và an toàn. Xin cảm ơn sự tận tâm của bạn!',
        'Cảm ơn {ten_goi} vì đã làm việc ngoài giờ để kịp tiến độ. Sự cố gắng của bạn được cả đội trân trọng.',
        'Tuyên dương {ten_goi} — một tấm gương về tinh thần trách nhiệm, kỷ luật và an toàn lao động.',
        'Chúc mừng {ten_goi} đã hoàn thành xuất sắc công trình được giao. {cong_ty} tự hào vì có bạn!',
        'Cảm ơn {ten_goi} vì những ý tưởng cải tiến giúp công việc của cả đội hiệu quả hơn.',
        'Ghi nhận {ten_goi} luôn chủ động, sáng tạo và sẵn sàng nhận việc khó. Xin chúc mừng và cảm ơn!',
        'Xin cảm ơn {ten_goi} đã tận tình hướng dẫn đồng nghiệp mới. Sự chia sẻ của bạn giúp cả đội cùng tiến bộ.',
        'Chúc mừng {ten_goi} với kết quả công việc nổi bật. Mong bạn tiếp tục tỏa sáng trên chặng đường tiếp theo!',
        'Tuyên dương {ten_goi} vì đã nhận được lời khen của khách hàng. Đó là niềm tự hào chung của {cong_ty}!',
        'Cảm ơn {ten_goi} vì sự kiên nhẫn và tỉ mỉ trong từng chi tiết — chất lượng công việc của bạn thật đáng khen.',
        'Ghi nhận {ten_goi} đã hỗ trợ đồng đội kịp thời trong lúc khó khăn. Tinh thần ấy thật đáng quý!',
        'Chúc mừng {ten_goi}! Những đóng góp của bạn đã giúp {cong_ty} hoàn thành mục tiêu đã đề ra.',
        'Cảm ơn {ten_goi} vì luôn đúng giờ, đúng hẹn và giữ chữ tín với khách hàng. Xin chúc mừng bạn!',
        'Tuyên dương {ten_goi} vì đã phát hiện và xử lý sớm sự cố, giúp khách hàng tránh được thiệt hại.',
        'Ghi nhận nỗ lực không ngừng của {ten_goi}. Kết quả hôm nay là phần thưởng xứng đáng cho bạn!',
        'Cảm ơn {ten_goi} đã luôn giữ thái độ tích cực và lan tỏa năng lượng tốt đến cả đội.',
        'Chúc mừng {ten_goi} — sự tận tâm và chuyên môn vững vàng của bạn là điều {cong_ty} luôn trân trọng.',
        'Ghi nhận {ten_goi} đã hoàn thành công việc với chất lượng cao, đảm bảo an toàn tuyệt đối. Xin cảm ơn!',
        'Tuyên dương {ten_goi}! Mong bạn tiếp tục là tấm gương sáng và nguồn cảm hứng cho mọi người.',
        'Xin chúc mừng {ten_goi}. Cảm ơn bạn vì đã luôn làm hết sức mình cho công việc và cho đồng đội.',
    ],
}
WISH_MAX = 20
LIMITS = {'eyebrow': 60, 'headline': 120, 'message': 400}
TIME_RE = re.compile(r'^([01]\d|2[0-3]):([0-5]\d)$')
UPCOMING_MAX_DAYS = 92
RUN_INLINE = False


class GreetingError(ValueError):
    pass


def tables_ready():
    from app.models import GreetingCard

    try:
        return GreetingCard._meta.db_table in connection.introspection.table_names()
    except Exception:
        return False


# ---------------------------------------------------------------- cài đặt

def get_settings():
    from app.models import GreetingSettings

    row, _ = GreetingSettings.objects.get_or_create(pk=1)
    return row


def type_config(row, kind):
    cfg = dict(DEFAULT_TYPES[kind])
    saved = (row.types or {}).get(kind) if row is not None else None
    if isinstance(saved, dict):
        for key in cfg:
            if key in saved:
                cfg[key] = saved[key]
    return cfg


def _clean_time(value):
    value = str(value or '').strip()
    if not TIME_RE.match(value):
        raise GreetingError('Giờ gửi phải dạng HH:MM (vd. 08:00).')
    return value


def _clean_template(kind, value):
    value = str(value or 'random').strip()
    if value != 'random' and value not in gr.templates_for(kind):
        raise GreetingError('Mẫu thiệp không hợp lệ.')
    return value


def _clean_text(value, field):
    value = str(value or '').replace('\r', '').strip()
    return value[:LIMITS[field]]


def save_settings(row, data, user):
    if 'show_company' in data:
        row.show_company = bool(data['show_company'])
    if 'show_logo' in data:
        row.show_logo = bool(data['show_logo'])
    if 'company_label' in data:
        row.company_label = str(data.get('company_label') or '').strip()[:80]
    types = dict(row.types or {})
    for kind, cfg in (data.get('types') or {}).items():
        if kind not in KINDS or not isinstance(cfg, dict):
            continue
        merged = type_config(row, kind)
        if 'enabled' in cfg:
            merged['enabled'] = bool(cfg['enabled'])
        if 'send_time' in cfg:
            merged['send_time'] = _clean_time(cfg['send_time'])
        if 'template' in cfg:
            merged['template'] = _clean_template(kind, cfg['template'])
        for field in ('eyebrow', 'headline', 'message'):
            if field in cfg:
                merged[field] = _clean_text(cfg[field], field)
        if 'wishes' in cfg:
            wishes, seen = [], set()
            for text in cfg.get('wishes') or []:
                text = _clean_text(text, 'message')
                if text and text not in seen:
                    seen.add(text)
                    wishes.append(text)
            merged['wishes'] = wishes[:WISH_MAX]
        types[kind] = merged
    row.types = types
    row.updated_by = user if getattr(user, 'pk', None) else None
    row.save()
    return row


def settings_payload(row):
    return {
        'show_company': row.show_company,
        'show_logo': row.show_logo,
        'company_label': row.company_label,
        'company_default': _company_short(None),
        'types': {kind: type_config(row, kind) for kind in KINDS},
        'kinds': [{'key': k, 'label': KIND_LABELS[k], 'auto': k in AUTO_KINDS} for k in KINDS],
        'templates': [{'key': k, 'name': v['name'], 'kind': v['kind']} for k, v in gr.TEMPLATES.items()],
        'wish_bank': WISHES,
    }


# ---------------------------------------------------------------- ai, khi nào

def can_see_birthdays(user):
    from app.permissions import user_has_module_action

    return bool(
        getattr(user, 'role', None) == 'admin'
        or user_has_module_action(user, 'hr_employees', 'view')
        or user_has_module_action(user, 'hr_attendance', 'view')
    )


def _in_year(d, year):
    try:
        return d.replace(year=year)
    except ValueError:  # 29/2 năm không nhuận
        return date(year, 2, 28)


def occasions_for(person, day):
    """Các dịp tự động của một hồ sơ rơi vào ngày `day`: [(kind, years)]."""
    out = []
    dob = person.date_of_birth
    if dob and _in_year(dob, day.year) == day and dob <= day:
        out.append(('birthday', None))
    start = person.contract_start_date
    if start:
        if start == day:
            out.append(('welcome', 0))
        elif start < day and _in_year(start, day.year) == day:
            out.append(('anniversary', day.year - start.year))
    return out


def auto_key(kind, person_id, day):
    return f'{kind}:{person_id}:{day.isoformat()}'


def send_moment(row, card_kind, day, send_at=None):
    if send_at:
        return send_at
    hh, mm = type_config(row, card_kind)['send_time'].split(':')
    return timezone.make_aware(datetime.combine(day, dtime(int(hh), int(mm))))


def _first_name(full_name):
    parts = (full_name or '').split()
    return parts[-1] if parts else ''


def _company_short(row):
    if row is not None and (row.company_label or '').strip():
        return row.company_label.strip()
    from app.services.company_profile import get_profile, _value

    profile = get_profile()
    return _value(profile, 'app_short') if profile is not None else 'GBC'


def fill(text, person, years, row):
    values = {
        'ten': (person.full_name or '').strip(),
        'ten_goi': _first_name(person.full_name),
        'so_nam': str(years or ''),
        'cong_ty': _company_short(row),
    }
    return re.sub(r'\{(ten|ten_goi|so_nam|cong_ty)\}', lambda m: values[m.group(1)], text or '')


def pick_template(kind, chosen, seed):
    if chosen and chosen != 'random' and chosen in gr.TEMPLATES:
        return chosen
    options = gr.templates_for(kind)
    return random.Random(seed).choice(options) if options else ''


# ---------------------------------------------------------------- dựng ảnh

def render_data(row, *, kind, person, years, day, template, eyebrow, headline, message):
    from app.services.company_profile import get_profile, _value

    cfg = type_config(row, kind)
    profile = get_profile()
    data = {
        'kind': kind,
        'template': pick_template(kind, template or cfg['template'], f'{kind}:{person.pk}:{day}'),
        'eyebrow': fill(eyebrow if eyebrow is not None else cfg['eyebrow'], person, years, row),
        'headline': fill(headline if headline is not None else cfg['headline'], person, years, row),
        'name': (person.full_name or '').strip(),
        'message': fill(message if message is not None else cfg['message'], person, years, row),
        'footer': day.strftime('%d/%m/%Y'),
        'company': _value(profile, 'name') if (row.show_company and profile is not None) else '',
        'logo': bytes(profile.logo) if (row.show_logo and profile is not None and profile.logo) else None,
    }
    if kind == 'anniversary' and years:
        data['big'] = f'{years} năm'
    return data


def card_data(row, card):
    return render_data(row, kind=card.kind, person=card.person, years=card.years, day=card.occasion_date,
                       template=card.template, eyebrow=card.eyebrow if card.eyebrow else None,
                       headline=card.headline if card.headline else None,
                       message=card.message if card.message else None)


def caption(data, kind):
    """Chú thích gửi kèm ảnh (HTML cho Telegram, ≤ 1000 ký tự)."""
    from html import escape

    icon = KIND_ICONS.get(kind, '🎉')
    title = ' '.join(x for x in (data.get('big'), data.get('headline')) if x)
    lines = [f'{icon} <b>{escape(title)}</b>', escape(data.get('name') or '')]
    if data.get('message'):
        lines += ['', f'<i>{escape(data["message"])}</i>']
    text = '\n'.join(lines)
    return text[:1000]


# ---------------------------------------------------------------- lịch sắp gửi

def upcoming(start, days, *, viewer=None):
    """Thiệp trong [start, start + days): thiệp tự động (ảo hoặc đã có dòng) + thiệp tuyên dương.
    Bỏ thiệp sinh nhật nếu người xem không được xem ngày sinh (trả số đã ẩn)."""
    from app.models import GreetingCard
    from app.services.invite_telegram import chat_user
    from app.services.messaging import channel_of
    from app.services.people import staff_profiles

    days = max(1, min(int(days), UPCOMING_MAX_DAYS))
    end = start + timedelta(days=days)
    row = get_settings()
    show_bday = viewer is None or can_see_birthdays(viewer)
    rows = {c.auto_key: c for c in GreetingCard.objects.select_related('person').defer('image').filter(
        occasion_date__gte=start, occasion_date__lt=end, auto_key__isnull=False)}
    manual = list(GreetingCard.objects.select_related('person').defer('image').filter(
        auto_key__isnull=True, occasion_date__gte=start, occasion_date__lt=end))
    manual_keys = {auto_key(c.kind, c.person_id, c.occasion_date) for c in manual}
    items, hidden = [], 0
    channel_cache = {}

    def channel(person):
        if person.pk not in channel_cache:
            target = chat_user(person)
            channel_cache[person.pk] = channel_of(target) if target is not None else None
        return channel_cache[person.pk]

    people = list(staff_profiles(active=True).only(
        'id', 'full_name', 'department', 'date_of_birth', 'contract_start_date', 'telegram_chat_id',
        'staff_profile_id'))
    for offset in range(days):
        day = start + timedelta(days=offset)
        for person in people:
            for kind, years in occasions_for(person, day):
                if auto_key(kind, person.pk, day) in manual_keys:
                    continue  # đã có thiệp lập tay cho dịp này
                if kind == 'birthday' and not show_bday:
                    hidden += 1
                    continue
                cfg = type_config(row, kind)
                card = rows.get(auto_key(kind, person.pk, day))
                item = _item(row, card, kind=kind, person=person, day=day, years=years, enabled=cfg['enabled'])
                item['channel'] = channel(person)
                items.append(item)
    for card in manual:
        if card.status == 'sent':
            continue
        if card.kind == 'birthday' and not show_bday:
            hidden += 1
            continue
        item = _item(row, card, kind=card.kind, person=card.person, day=card.occasion_date, years=card.years,
                     enabled=True)
        item['channel'] = channel(card.person)
        items.append(item)
    items.sort(key=lambda it: (it['send_at'] or '', it['person_name']))
    return {'items': items, 'hidden_birthdays': hidden, 'enabled': {k: type_config(row, k)['enabled'] for k in KINDS}}


def _item(row, card, *, kind, person, day, years, enabled):
    when = send_moment(row, kind, day, card.send_at if card is not None else None)
    status = card.status if card is not None else ('planned' if enabled else 'off')
    return {
        'id': card.pk if card is not None else None,
        'kind': kind,
        'kind_label': KIND_LABELS[kind],
        'person_id': person.pk,
        'person_name': person.full_name,
        'department': person.department or '',
        'occasion_date': day.isoformat(),
        'years': years,
        'send_at': timezone.localtime(when).isoformat() if when else None,
        'custom_time': bool(card is not None and card.send_at),
        'status': status,
        'error': card.error if card is not None else '',
        'template': (card.template if card is not None else '') or '',
        'eyebrow': card.eyebrow if card is not None else '',
        'headline': card.headline if card is not None else '',
        'message': card.message if card is not None else '',
        'sent_at': card.sent_at.isoformat() if card is not None and card.sent_at else None,
        'has_image': bool(card is not None and card.image_version),
        'auto': card is None or bool(card.auto_key),
        'repeat_yearly': bool(card is not None and card.repeat_yearly),
    }


def history(*, year=None, viewer=None, limit=500):
    from app.models import GreetingCard

    qs = GreetingCard.objects.select_related('person', 'created_by').defer('image').filter(
        status__in=('sent', 'failed', 'skipped'))
    if year:
        qs = qs.filter(occasion_date__year=year)
    if viewer is not None and not can_see_birthdays(viewer):
        qs = qs.exclude(kind='birthday')
    row = get_settings()
    out = []
    for card in qs.order_by('-occasion_date', '-id')[:limit]:
        item = _item(row, card, kind=card.kind, person=card.person, day=card.occasion_date, years=card.years,
                     enabled=True)
        item['channel'] = card.channel
        item['created_by'] = card.created_by.full_name if card.created_by else ''
        out.append(item)
    return out


def manual_cards(*, kind=None, viewer=None, limit=500):
    """Thiệp lập tay chưa gửi (mọi ngày, gần nhất trước) — tab «Thiệp đã tạo»."""
    from app.models import GreetingCard

    qs = GreetingCard.objects.select_related('person', 'created_by').defer('image').filter(
        auto_key__isnull=True).exclude(status__in=('sent', 'sending'))
    if kind in KINDS:
        qs = qs.filter(kind=kind)
    if viewer is not None and not can_see_birthdays(viewer):
        qs = qs.exclude(kind='birthday')
    row = get_settings()
    out = []
    for card in qs.order_by('occasion_date', 'id')[:limit]:
        item = _item(row, card, kind=card.kind, person=card.person, day=card.occasion_date, years=card.years,
                     enabled=True)
        item['created_by'] = card.created_by.full_name if card.created_by else ''
        out.append(item)
    return out


def person_dates(person_id, *, viewer=None, today=None):
    """Gợi ý ngày dịp cho form «Tạo thiệp»: sinh nhật / kỷ niệm / ngày vào làm kế tiếp (chỉ khi được xem hồ sơ riêng tư)."""
    person = _person(person_id)
    today = today or timezone.localdate()
    if viewer is not None and not can_see_birthdays(viewer):
        return {'allowed': False}

    def next_of(d):
        if not d:
            return None
        nxt = _in_year(d, today.year)
        return nxt if nxt >= today else _in_year(d, today.year + 1)

    out = {'allowed': True, 'birthday': None, 'anniversary': None, 'years': None, 'welcome': None}
    if person.date_of_birth:
        out['birthday'] = next_of(person.date_of_birth).isoformat()
    start = person.contract_start_date
    if start:
        out['welcome'] = start.isoformat()
        nxt = next_of(start)
        if nxt.year > start.year:
            out['anniversary'] = nxt.isoformat()
            out['years'] = nxt.year - start.year
    return out


# ---------------------------------------------------------------- sửa / bỏ qua / thiệp lập tay

def _person(person_id):
    from app.services.people import staff_profiles

    person = staff_profiles(active=True).filter(pk=person_id).first()
    if person is None:
        raise GreetingError('Không tìm thấy nhân viên (hoặc đã nghỉ việc).')
    return person


def _parse_dt(value):
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(str(value).replace('Z', '+00:00'))
    except ValueError as exc:
        raise GreetingError('Giờ gửi không hợp lệ.') from exc
    return timezone.make_aware(dt) if timezone.is_naive(dt) else dt


def _apply_fields(card, data):
    if 'template' in data:
        card.template = '' if data['template'] in (None, '', 'random') else _clean_template(card.kind, data['template'])
    for field in ('eyebrow', 'headline', 'message'):
        if field in data:
            setattr(card, field, _clean_text(data[field], field))
    if 'send_at' in data:
        card.send_at = _parse_dt(data['send_at'])


def save_override(data, user):
    """Sửa / bỏ qua một thiệp tự động trước giờ gửi: tạo (hoặc cập nhật) dòng theo auto_key."""
    from app.models import GreetingCard

    kind = data.get('kind')
    if kind not in AUTO_KINDS:
        raise GreetingError('Loại thiệp không hợp lệ.')
    person = _person(data.get('person_id'))
    try:
        day = date.fromisoformat(str(data.get('occasion_date')))
    except ValueError as exc:
        raise GreetingError('Ngày dịp không hợp lệ.') from exc
    match = [y for k, y in occasions_for(person, day) if k == kind]
    if not match:
        raise GreetingError('Ngày này không phải dịp của nhân viên.')
    with transaction.atomic():
        card, _ = GreetingCard.objects.select_for_update().get_or_create(
            auto_key=auto_key(kind, person.pk, day),
            defaults={'kind': kind, 'person': person, 'occasion_date': day, 'years': match[0], 'created_by': user},
        )
        if card.status in ('sent', 'sending'):
            raise GreetingError('Thiệp đã gửi, không sửa được.')
        _apply_fields(card, data)
        if 'skip' in data:
            card.status = 'skipped' if data['skip'] else 'scheduled'
        card.save()
    return card


def _parse_day(value):
    try:
        return date.fromisoformat(str(value)[:10])
    except (TypeError, ValueError) as exc:
        raise GreetingError('Chọn ngày dịp.') from exc


def _clean_years(value):
    if value in (None, ''):
        return None
    try:
        years = int(value)
    except (TypeError, ValueError) as exc:
        raise GreetingError('Số năm không hợp lệ.') from exc
    if not 1 <= years <= 80:
        raise GreetingError('Số năm phải từ 1 tới 80.')
    return years


def _apply_manual(card, data):
    """Ngày dịp, số năm, lặp hằng năm của thiệp lập tay + kiểm tra chung (dùng khi tạo và khi sửa)."""
    if 'occasion_date' in data:
        card.occasion_date = _parse_day(data['occasion_date'])
    if 'years' in data:
        card.years = _clean_years(data['years'])
    if 'repeat_yearly' in data:
        card.repeat_yearly = bool(data['repeat_yearly'])
    if card.kind == 'welcome':
        card.repeat_yearly = False
    if card.kind == 'anniversary' and not card.years:
        start = getattr(card.person, 'contract_start_date', None)
        if start and start < card.occasion_date:
            card.years = card.occasion_date.year - start.year
        else:
            raise GreetingError('Nhập số năm làm việc.')
    if card.kind == 'commend' and not card.headline:
        raise GreetingError('Nhập nội dung tuyên dương (tiêu đề thiệp).')


def _check_duplicate(card):
    from app.models import GreetingCard

    clash = GreetingCard.objects.filter(
        auto_key__isnull=True, kind=card.kind, person_id=card.person_id, occasion_date=card.occasion_date,
    ).exclude(status__in=('sent', 'sending', 'skipped'))
    if card.pk:
        clash = clash.exclude(pk=card.pk)
    if card.kind != 'commend' and clash.exists():
        raise GreetingError(f'Đã có thiệp {KIND_LABELS[card.kind].lower()} cho nhân viên này vào ngày '
                            f'{card.occasion_date:%d/%m/%Y}.')


def create_card(data, user, *, send_now=False):
    """«Tạo thiệp» — một thiệp lập tay cho 4 loại. Tuyên dương mặc định gửi hôm nay."""
    from app.models import GreetingCard

    kind = data.get('kind') or 'commend'
    if kind not in KINDS:
        raise GreetingError('Loại thiệp không hợp lệ.')
    person = _person(data.get('person_id'))
    now = timezone.now()
    if data.get('occasion_date'):
        day = _parse_day(data['occasion_date'])
    elif kind == 'commend':
        day = timezone.localtime(_parse_dt(data.get('send_at')) or now).date()
    else:
        raise GreetingError('Chọn ngày dịp.')
    card = GreetingCard(kind=kind, person=person, occasion_date=day, created_by=user,
                        repeat_yearly=bool(data.get('repeat_yearly', kind in ('birthday', 'anniversary'))))
    _apply_fields(card, {k: v for k, v in data.items() if k != 'send_at'})
    card.send_at = None if send_now else _parse_dt(data.get('send_at'))
    if card.send_at and timezone.localtime(card.send_at).date() != day and kind != 'commend':
        raise GreetingError('Giờ gửi phải nằm trong ngày dịp.')
    if kind == 'commend' and card.send_at:
        card.occasion_date = timezone.localtime(card.send_at).date()
    _apply_manual(card, {k: v for k, v in data.items() if k in ('years',)})
    if not send_now and card.occasion_date < timezone.localdate(now):
        raise GreetingError('Ngày dịp đã qua — bật «Gửi ngay» hoặc chọn ngày khác.')
    _check_duplicate(card)
    card.save()
    return card


def create_commend(data, user):
    """Giữ cho API cũ: thiệp tuyên dương, `send_at` trống = gửi ở vòng kế tiếp."""
    data = {**data, 'kind': 'commend'}
    if not data.get('send_at'):
        data['send_at'] = timezone.now().isoformat()
    return create_card(data, user)


def update_card(card, data):
    if card.status in ('sent', 'sending'):
        raise GreetingError('Thiệp đã gửi, không sửa được.')
    _apply_fields(card, data)
    if not card.auto_key:
        _apply_manual(card, data)
        if card.send_at and card.kind != 'commend' and timezone.localtime(card.send_at).date() != card.occasion_date:
            raise GreetingError('Giờ gửi phải nằm trong ngày dịp.')
        if card.kind == 'commend' and card.send_at:
            card.occasion_date = timezone.localtime(card.send_at).date()
        if 'occasion_date' in data and card.occasion_date < timezone.localdate():
            raise GreetingError('Ngày dịp đã qua — chọn ngày khác.')
        _check_duplicate(card)
    if 'skip' in data:
        card.status = 'skipped' if data['skip'] else 'scheduled'
    elif card.status == 'failed':
        card.status = 'scheduled'
        card.error = ''
    card.save()
    return card


# ---------------------------------------------------------------- gửi

def _log(user, status, detail, card):
    from app.models import TelegramMessageLog
    from app.services.telegram_service import _log as tg_log

    try:
        tg_log(user, kind=TelegramMessageLog.KIND_EVENT, status=status, detail=detail,
               source_type='greeting', source_id=card.pk)
    except Exception:
        logger.warning('greeting log failed', exc_info=True)


def _deliver(target, image, data, card):
    """Gửi ảnh + chú thích theo kênh của người nhận. Trả kênh. Lỗi → RuntimeError."""
    from app.services import messaging, signed_media
    from app.services.announce_share import send_photo, zalo_caption
    from app.services.telegram_service import bot_token, get_settings as tg_settings

    text = caption(data, card.kind)
    if messaging.channel_of(target) == messaging.CHANNEL_ZALO:
        url = signed_media.greeting_url(card)
        chat = messaging.zalo_chat_of(target) if url else None
        if url and chat is not None:
            from app.services import zalo_service

            zrow = zalo_service.get_settings()
            result = zalo_service.send_photo(zrow, chat.chat_id, url, zalo_caption(text)) if zrow else {'ok': False}
            if result.get('ok'):
                return messaging.CHANNEL_ZALO
        messaging.send_to(target, text, kind='event')
        return messaging.CHANNEL_ZALO
    if not target.telegram_chat_id or not messaging.telegram_enabled():
        raise RuntimeError('Chưa liên kết Telegram / Zalo hoặc kênh đang tắt')
    send_photo(bot_token(tg_settings()), target.telegram_chat_id, image, text)
    return messaging.CHANNEL_TELEGRAM


def send_card(card_id):
    """Dựng ảnh + gửi một thiệp đang 'scheduled' (nhận việc bằng update → 'sending'). Trả True nếu đã gửi."""
    from app.models import GreetingCard
    from app.services.invite_telegram import chat_user

    if not GreetingCard.objects.filter(pk=card_id, status='scheduled').update(status='sending', error=''):
        return False
    card = GreetingCard.objects.select_related('person').get(pk=card_id)
    row = get_settings()
    target = chat_user(card.person)
    if target is None:
        GreetingCard.objects.filter(pk=card_id).update(status='failed', error='Chưa liên kết Telegram / Zalo')
        _log(card.person, 'skipped', f'Thiệp {KIND_LABELS[card.kind]}: chưa liên kết bot', card)
        return False
    try:
        data = card_data(row, card)
        image = gr.render(data)
        version = hashlib.sha256(image).hexdigest()[:16]
        GreetingCard.objects.filter(pk=card_id).update(image=image, image_version=version, template=data['template'])
        card.image, card.image_version = image, version
        channel = _deliver(target, image, data, card)
    except Exception as exc:
        msg = str(exc)[:200] or 'Lỗi gửi'
        GreetingCard.objects.filter(pk=card_id).update(status='failed', error=msg)
        _log(target, 'failed', f'Thiệp {KIND_LABELS[card.kind]}: {msg}', card)
        return False
    GreetingCard.objects.filter(pk=card_id).update(status='sent', sent_at=timezone.now(), channel=channel, error='')
    _log(target, 'sent', f'Thiệp {KIND_LABELS[card.kind]}' + (' (Zalo)' if channel == 'zalo' else ''), card)
    if card.repeat_yearly and not card.auto_key:
        try:
            _schedule_next(card)
        except Exception:
            logger.warning('greeting next-year copy failed', exc_info=True)
    return True


def _schedule_next(card, today=None):
    """Thiệp lặp hằng năm: lập bản cùng ngày năm sau (năm đầu tiên chưa qua), số năm + tương ứng."""
    from app.models import GreetingCard

    today = today or timezone.localdate()
    year = card.occasion_date.year + 1
    while _in_year(card.occasion_date, year) < today:
        year += 1
    day = _in_year(card.occasion_date, year)
    if GreetingCard.objects.filter(auto_key__isnull=True, kind=card.kind, person_id=card.person_id,
                                   occasion_date=day).exists():
        return None
    send_at = None
    if card.send_at:
        local = timezone.localtime(card.send_at)
        send_at = timezone.make_aware(datetime.combine(day, local.time().replace(tzinfo=None)))
    return GreetingCard.objects.create(
        kind=card.kind, person_id=card.person_id, occasion_date=day, send_at=send_at, repeat_yearly=True,
        years=(card.years + (year - card.occasion_date.year)) if card.years else None,
        template=card.template,  # lựa chọn gốc (send_card chỉ ghi mẫu đã bốc vào DB, không vào biến card)
        eyebrow=card.eyebrow, headline=card.headline, message=card.message, created_by=card.created_by,
    )


def send_test(viewer, data):
    """Gửi thử một thiệp (đang soạn) cho chính người bấm. Không lưu dòng nào."""
    from types import SimpleNamespace

    from app.services.invite_telegram import chat_user

    target = chat_user(viewer)
    if target is None:
        raise GreetingError('Bạn chưa liên kết Telegram / Zalo nên chưa nhận được tin thử.')
    person, kind, day, years, preview = preview_data(data)
    image = gr.render(preview)
    fake = SimpleNamespace(pk=None, kind=kind, image_version='')
    try:
        from app.services import messaging
        if messaging.channel_of(target) == messaging.CHANNEL_ZALO:
            messaging.send_to(target, '🧪 Tin thử — thiệp chúc mừng (Zalo chỉ nhận ảnh khi thiệp gửi thật):\n'
                              + caption(preview, kind), kind='event')
        else:
            _deliver(target, image, preview, fake)
    except Exception as exc:
        raise GreetingError(f'Gửi thử lỗi: {exc}') from exc
    return True


def preview_data(data):
    """(person, kind, day, years, render data) cho xem trước / gửi thử theo dữ liệu đang soạn."""
    row = get_settings()
    kind = data.get('kind')
    if kind not in KINDS:
        raise GreetingError('Loại thiệp không hợp lệ.')
    person = _person(data.get('person_id')) if data.get('person_id') else _sample_person()
    try:
        day = date.fromisoformat(str(data.get('occasion_date'))) if data.get('occasion_date') else timezone.localdate()
    except ValueError:
        day = timezone.localdate()
    years = data.get('years')
    if kind == 'anniversary' and not years:
        start = getattr(person, 'contract_start_date', None)
        years = (day.year - start.year) if start and start < day else 5
    template = data.get('template') or None
    fields = {f: (_clean_text(data[f], f) if data.get(f) not in (None, '') else None)
              for f in ('eyebrow', 'headline', 'message')}
    preview = render_data(row, kind=kind, person=person, years=years, day=day, template=template, **fields)
    if kind == 'commend' and not preview['headline']:
        preview['headline'] = 'Nội dung tuyên dương'
    return person, kind, day, years, preview


def _sample_person():
    from types import SimpleNamespace

    return SimpleNamespace(pk=0, full_name='Nguyễn Văn An', contract_start_date=None)


def run_due(now=None):
    """Vòng mỗi phút (telegram_tick): tạo + gửi thiệp tự động hôm nay đã tới giờ, gửi thiệp đã hẹn."""
    from app.models import GreetingCard
    from app.services.people import staff_profiles

    if not tables_ready():
        return {}
    from app.services.invite_telegram import can_deliver

    if not can_deliver():  # công tắc «Bật bot gửi tin» tắt / chưa có bot nào → không tạo, không gửi
        return {'off': True}
    now = now or timezone.now()
    today = timezone.localdate(now)
    row = get_settings()
    created = 0
    due_kinds = [k for k in AUTO_KINDS if type_config(row, k)['enabled']
                 and now >= send_moment(row, k, today)]
    if due_kinds:
        manual_keys = {auto_key(k, pid, today) for k, pid in GreetingCard.objects.filter(
            auto_key__isnull=True, occasion_date=today).values_list('kind', 'person_id')}
        for person in staff_profiles(active=True).only('id', 'date_of_birth', 'contract_start_date'):
            for kind, years in occasions_for(person, today):
                if kind not in due_kinds or auto_key(kind, person.pk, today) in manual_keys:
                    continue
                _, made = GreetingCard.objects.get_or_create(
                    auto_key=auto_key(kind, person.pk, today),
                    defaults={'kind': kind, 'person_id': person.pk, 'occasion_date': today, 'years': years},
                )
                created += int(made)
    sent = 0
    candidates = GreetingCard.objects.filter(status='scheduled', occasion_date=today).values_list(
        'pk', 'kind', 'send_at', 'auto_key')
    for pk, kind, send_at, key in list(candidates):
        # Thiệp tự động của loại đang tắt thì thôi; thiệp lập tay luôn gửi.
        if key and kind in AUTO_KINDS and not type_config(row, kind)['enabled'] and not send_at:
            continue
        if now >= send_moment(row, kind, today, send_at):
            sent += int(send_card(pk))
    # Thiệp lập tay hẹn ngày cũ mà chưa gửi được (máy chủ tắt) — vẫn gửi bù (≤ 7 ngày); thiệp tự động ngày cũ thì thôi.
    for pk in list(GreetingCard.objects.filter(status='scheduled', auto_key__isnull=True, occasion_date__lt=today,
                                               occasion_date__gte=today - timedelta(days=7))
                   .values_list('pk', flat=True)):
        sent += int(send_card(pk))
    return {'created': created, 'sent': sent}
