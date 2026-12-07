# Nhật ký phiên bản Hit 1M

## v50 – 7/12/2026
- Gom bản mới nhất (v49) từ các thư mục `ban-moi-39`, `ban-47c`, `app-moi` về **một thư mục duy nhất**: `hit1m-chuan`. Từ nay chỉ sửa ở đây.
- Thẩm mỹ: một màu nhấn duy nhất (đỏ hồng #fa2d48); biểu tượng vẽ SVG thay emoji trên các thẻ playlist; nút Phát, Tổng kết, chip phòng chung cùng tông.
- Thanh điều hướng có nhãn chữ (Hôm nay / Thư viện / Tìm kiếm) và nền mờ dần, nội dung không còn lộ dưới các nút.
- Thông báo khi trống viết cho người dùng; hướng dẫn kỹ thuật (GitHub Actions, config.js) chuyển vào console.
- Kỹ thuật: tách `app.js` (1.314 dòng) thành 12 file trong thư mục `js/`, giữ nguyên thứ tự chạy; 34 chỗ "bắt lỗi rồi im lặng" và các `.catch(() => {})` nay ghi vào nhật ký lỗi (giữ 40 lỗi gần nhất). Thêm nút **Chép nhật ký lỗi** trong bảng cài đặt của màn phát.

## Cấu trúc thư mục `js/`
| File | Nội dung |
|---|---|
| 00-nhat-ky-loi.js | Ghi lỗi |
| 01-co-ban.js | Hàm dùng chung, trạng thái, đồng hồ vị trí phát |
| 02-phat-nhac.js | Mở app nhạc ngoài, trình phát YouTube, chọn bài |
| 03-loi-karaoke.js | Lời bài hát, chế độ Lời/Đĩa/Karaoke, màn hình lời |
| 04-danh-sach.js | Danh sách bài, trang Hôm nay, thư viện |
| 05-hang-cho.js | Hàng chờ karaoke, phòng chung, chế độ TV |
| 06-tim-kiem.js | Thanh tab, tìm kiếm, thẻ thể loại, cài đặt cách phát |
| 07-khoi-dong.js | Nạp danh sách bài, khởi động |
| 08-giao-dien-mau.js | Màu nền theo ảnh bìa |
| 09-menu.js | Menu ⋯ |
| 10-sao-luu.js | Sao lưu / khôi phục, bảo vệ dữ liệu |
| 11-thu-am.js | Thu âm giọng hát |
| 12-ho-so-chia-se.js | Hồ sơ người nghe, tổng kết, chia sẻ link, nhật ký lỗi |

Lưu ý: thứ tự nạp các file trong `index.html` phải giữ nguyên.
