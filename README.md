# Dewdew

Trình duyệt web cho Windows, macOS và Linux, xây trên Electron (engine Chromium).

- **Tab:** kéo thả, nhân đôi, tắt tiếng, mở lại tab vừa đóng, khôi phục phiên trước
- **Thanh địa chỉ:** gợi ý từ dấu trang và lịch sử; chọn Google, Bing, DuckDuckGo hoặc Cốc Cốc
- **Dấu trang:** thanh dấu trang, đổi tên, nhập và xuất file HTML của Chrome, Safari, Firefox, Opera
- **Lịch sử, tải xuống, tìm trong trang, phóng to, in, lưu trang, xem PDF**
- **Mật khẩu:** hỏi lưu khi đăng nhập, điền khi bạn bấm, nhập và xuất CSV
- **Tiện ích Chrome:** cài thẳng từ Chrome Web Store
- **Tự cập nhật** trên Windows và Linux; macOS báo khi có bản mới
- **Đổi User-Agent và proxy** cho toàn bộ trình duyệt bằng nút quả địa cầu: chọn mẫu, tự nhập hoặc random số phiên bản
- **Riêng tư:** cửa sổ riêng tư, chặn quảng cáo và trình theo dõi, hỏi trước khi cấp quyền
- **Giao diện** sáng và tối

## Chạy

```sh
npm install
npm start
```

## Tạo file cài đặt

`npm run dist` tạo file cho hệ điều hành đang dùng, trong thư mục `dist/`. Để có đủ `.exe`, `.dmg` và `.AppImage`, chạy workflow **Build** ở tab Actions trên GitHub.

Các file này chưa được ký, nên Windows và macOS sẽ cảnh báo khi mở lần đầu.

## Phát hành bản mới

1. Tăng `version` trong `package.json` và commit.
2. Tạo và đẩy tag cùng số: `git tag v1.2.0 && git push origin v1.2.0`.

Workflow **Build** sẽ tạo file cho cả ba hệ điều hành rồi đăng lên GitHub Releases. Máy đã cài Dewdew kiểm tra ở đó lúc khởi động và mỗi 4 giờ.

**Repo phải công khai** thì máy người dùng mới tải được bản mới. Nếu muốn giữ mã nguồn riêng tư, hãy đăng bản phát hành ở một repo công khai khác và sửa `repository` trong `package.json` cùng lệnh `gh release create` trong workflow. macOS cần chứng chỉ Apple Developer thì mới tự cài được.

## Kiểm tra

```sh
npm test           # logic
npm run test:e2e   # chạy trình duyệt thật; Linux không màn hình: xvfb-run -a npm run test:e2e
```

Chạy bằng người dùng thường, vì root phải tắt sandbox và khi đó phần nền của tiện ích bị thiếu API.

## Phím tắt (macOS dùng Cmd thay Ctrl, trừ khi ghi khác)

| Phím | Việc |
|---|---|
| Ctrl+T / Ctrl+W / Ctrl+Shift+T | Mở / đóng / mở lại tab |
| Ctrl+Tab / Ctrl+Shift+Tab | Tab kế tiếp / trước (macOS cũng dùng Ctrl) |
| Ctrl+1..8 / Ctrl+9 | Tab theo vị trí / tab cuối |
| Ctrl+N / Ctrl+Shift+N | Cửa sổ mới / cửa sổ riêng tư |
| Ctrl+L | Tới thanh địa chỉ |
| Ctrl+F, F3 | Tìm trong trang |
| Ctrl+R, F5 / Ctrl+Shift+R | Tải lại / tải lại bỏ qua bộ nhớ đệm |
| Alt+← / Alt+→ | Quay lại / tiến tới (macOS: Cmd+[ / Cmd+]) |
| Ctrl++ / Ctrl+- / Ctrl+0 | Phóng to / thu nhỏ / cỡ thật |
| Ctrl+D | Lưu hoặc bỏ dấu trang |
| Ctrl+Shift+O / Ctrl+H / Ctrl+J | Dấu trang / lịch sử (macOS: Cmd+Y) / tải xuống (macOS: Alt+Cmd+L) |
| Ctrl+S / Ctrl+P | Lưu trang / in |
| F11 | Toàn màn hình (macOS: Ctrl+Cmd+F) |
| Ctrl+Shift+I, F12 | Công cụ nhà phát triển (macOS: Alt+Cmd+I) |

## Cấu trúc

- `src/main.js`: khởi động, dữ liệu chung, session, lệnh từ giao diện
- `src/window.js`: một cửa sổ và các lệnh của nó
- `src/tabs.js`: các tab trong cửa sổ, mỗi tab là một `WebContentsView`
- `src/menu.js`: menu, phím tắt, menu chuột phải
- `src/history.js`, `bookmarks.js`, `downloads.js`, `settings.js`: dữ liệu, lưu bằng `store.js`
- `src/network.js`: User-Agent và proxy cho toàn trình duyệt; `proxy.js` đọc các cách viết địa chỉ proxy
- `src/passwords.js`: kho mật khẩu mã hóa; `logins.js` và `page-preload.js` nhận ra ô đăng nhập trong trang
- `src/extensions.js`: tiện ích Chrome; `updater.js`: tự cập nhật
- `vendor/adm-zip/`: bản giải nén an toàn thay cho thư viện `adm-zip` đang có lỗ hổng
- `src/adblock.js`, `permissions.js`, `address.js`, `user-agent.js`
- `src/ui/`: giao diện; `pages.js` vẽ các trang nội bộ `dewdew://`

Trang web chạy trong sandbox và không gọi được Node.js. `page-preload.js` chạy ở thế giới riêng, trang không chạm tới được. Nên cập nhật Electron đều đặn để nhận bản vá bảo mật của Chromium.

## Giới hạn

- **Tiện ích:** Electron chỉ hỗ trợ một phần API của Chrome, và chỉ nhận tiện ích Manifest V3 từ cửa hàng. Tiện ích chặn quảng cáo có thể không chặn được yêu cầu mạng.
- **Mật khẩu:** được mã hóa bằng khóa của hệ điều hành (Keychain, DPAPI, GNOME Keyring hoặc KWallet). Ai dùng được tài khoản máy tính của bạn thì xem được mật khẩu. Không điền trong iframe và cửa sổ popup.
- **User-Agent:** chỉ đổi chuỗi User-Agent. Trang web vẫn có thể nhận ra máy thật qua kích thước màn hình, `navigator.platform`...
- **Proxy:** hỗ trợ http, https, socks4, socks5; SOCKS có mật khẩu thì Chromium không hỗ trợ. Địa chỉ `localhost` luôn đi thẳng.
- **Chưa có:** đồng bộ giữa các máy, video có DRM (Netflix).
