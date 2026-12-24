// Danh sách gọn các máy chủ quảng cáo và theo dõi phổ biến. Tên miền con cũng bị chặn.
const BLOCKED = new Set(`
2mdn.net adcolony.com adform.net adnxs.com adroll.com adsafeprotected.com adservice.google.com
adsrvr.org adsterra.com adtechus.com advertising.com amazon-adsystem.com amplitude.com
app-measurement.com appsflyer.com bidswitch.net bluekai.com branch.io casalemedia.com
chartbeat.com chartbeat.net clarity.ms contextweb.com crazyegg.com criteo.com criteo.net
demdex.net doubleclick.net doubleverify.com everesttech.net exoclick.com fullstory.com
google-analytics.com googleadservices.com googlesyndication.com googletagservices.com
hotjar.com hotjar.io indexww.com inmobi.com innity.com innity.net krxd.net mathtag.com media.net
mgid.com mixpanel.com moatads.com mookie1.com mouseflow.com omtrdc.net onclickads.net
openx.net outbrain.com popads.net popcash.net propellerads.com pubmatic.com quantserve.com
revcontent.com rlcdn.com rubiconproject.com scorecardresearch.com sharethrough.com
smartadserver.com taboola.com tapad.com teads.tv tribalfusion.com turn.com yieldmo.com zedo.com
admicro.vn adtima.vn ants.vn eclick.vn novanet.vn
`.trim().split(/\s+/))

function hostOf(url) {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

function listed(host) {
  for (let name = host; name.includes('.'); name = name.slice(name.indexOf('.') + 1)) {
    if (BLOCKED.has(name)) return true
  }
  return false
}

// Không chặn khi người dùng đang ở chính trang đó (ví dụ mở mixpanel.com).
function shouldBlock(url, pageUrl) {
  return listed(hostOf(url)) && !listed(hostOf(pageUrl))
}

module.exports = { hostOf, shouldBlock }
