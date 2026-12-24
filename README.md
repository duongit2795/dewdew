# Dewdew

Trình duyệt web cho máy tính, xây trên Electron (engine Chromium).

```sh
npm install
npm start      # chạy trình duyệt
npm test       # chạy unit test
```

## Phím tắt (macOS dùng Cmd thay Ctrl)

| Phím | Việc |
|---|---|
| Ctrl+T / Ctrl+W | Mở / đóng tab |
| Ctrl+Tab / Ctrl+Shift+Tab | Tab kế tiếp / trước (macOS cũng dùng Ctrl) |
| Ctrl+L | Tới thanh địa chỉ |
| Ctrl+R, F5 | Tải lại |
| Alt+← / Alt+→ | Quay lại / tiến tới (macOS: Cmd+[ / Cmd+]) |
| Ctrl+Shift+I | Công cụ nhà phát triển (macOS: Alt+Cmd+I) |

## Cấu trúc

- `src/main.js`: khởi động, cửa sổ, lệnh từ giao diện
- `src/tabs.js`: quản lý tab, mỗi tab là một `WebContentsView`
- `src/address.js`: phân biệt địa chỉ và từ khóa tìm kiếm
- `src/permissions.js`: hỏi quyền camera, vị trí, thông báo...
- `src/user-agent.js`: User-Agent của Chrome kèm `Dewdew/1.0`
- `src/menu.js`: menu, phím tắt, menu chuột phải
- `src/ui/`: thanh tab, thanh địa chỉ, tab trống, trang lỗi
