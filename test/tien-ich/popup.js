chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => { document.getElementById('tab').textContent = tab.title })
