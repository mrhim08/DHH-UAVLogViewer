// Where Cesium finds its Workers, Assets, ThirdParty and Widgets folders: the folder of the page,
// whatever follows it in the address (index.html, ?file=..., #/plot). Cesium's own guess from
// the page URL fails on https://host/index.html?file=..., asking for index.html/Assets/...
export function cesiumBaseUrl(href) {
    const url = new URL(href);
    return (
        url.origin + url.pathname.slice(0, url.pathname.lastIndexOf("/") + 1)
    );
}
