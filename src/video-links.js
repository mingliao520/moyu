// Accept copied share messages as well as complete URLs. Never treat a message
// as an executable command or send arbitrary links to the system browser.
const videoLinks = (() => {
  const sites = [
    { name: '抖音', home: 'https://www.douyin.com/', domains: ['douyin.com', 'iesdouyin.com'] },
    { name: '哔哩哔哩', home: 'https://www.bilibili.com/', domains: ['bilibili.com', 'b23.tv'] },
  ];

  function parse(value) {
    if (
      typeof value !== 'string' ||
      !/^https:\/\//i.test(value) ||
      value.length > 4096 ||
      /[\\\x00-\x20]/.test(value)
    )
      return null;
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
      const site = sites.find(({ domains }) =>
        domains.some((domain) => url.hostname === domain || url.hostname.endsWith('.' + domain))
      );
      if (!site) return null;
      const shared = url.pathname.match(/^\/share\/video\/(\d+)\/?$/);
      if (site === sites[0] && shared) return { name: site.name, url: site.home + 'video/' + shared[1] };
      return { name: site.name, url: url.href };
    } catch {
      return null;
    }
  }

  function fromText(text) {
    if (typeof text !== 'string' || text.length > 8192) return null;
    const links = text.match(/https:\/\/[^\s<>"'，。！？、；：）】《》]+/gi) || [];
    for (const item of links) {
      const link = parse(item.replace(/[.,!;)]+$/, ''));
      if (link) return link;
    }
    return null;
  }
  return { sites, parse, fromText };
})();
if (typeof module !== 'undefined') module.exports = videoLinks;
