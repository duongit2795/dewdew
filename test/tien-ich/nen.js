chrome.runtime.onMessage.addListener((message, sender, reply) => {
  chrome.action.setBadgeText({ text: 'ok' })
  reply(`nền nhận ${message}`)
})
