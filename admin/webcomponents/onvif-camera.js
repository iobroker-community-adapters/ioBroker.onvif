var e=[`header`,`staticText`,`divider`];function t(e,t){return e==null?``:typeof e==`object`?e[t]||e.en||Object.values(e).find(e=>!!e)||``:String(e)}function n(t){let n={};for(let[r,i]of Object.entries(t.items||{}))i&&!e.includes(i.type)&&(n[r]=i.type);return n}function r(e){return typeof e==`string`?e:typeof e==`number`||typeof e==`boolean`?e.toString():JSON.stringify(e)}function i(e,t){if(t!=null)switch(e){case`number`:case`slider`:{if(typeof t==`number`)return Number.isFinite(t)?t:void 0;let e=r(t).trim().replace(`,`,`.`);if(!e)return;let n=Number(e);return Number.isFinite(n)?n:void 0}case`checkbox`:return t===!0||t===`true`||t===1||t===`1`;default:return r(t)}}function a(e,t){let n={};for(let[r,a]of Object.entries(e)){let e=i(a,t[r]);e!==void 0&&(n[r]=e)}return n}var o=`iob-dialog-close`;function s(e){return!!e.form}var c=`"Roboto", "Helvetica", "Arial", sans-serif`,l=Object.freeze({type:`light`,primary:`#3399CC`,primaryContrast:`#FFFFFF`,secondary:`#164477`,secondaryContrast:`#FFFFFF`,background:`#FFFFFF`,paper:`#FFFFFF`,text:`rgba(0, 0, 0, 0.87)`,textSecondary:`rgba(0, 0, 0, 0.6)`,divider:`rgba(0, 0, 0, 0.12)`,error:`#D32F2F`,warning:`#ED6C02`,info:`#0288D1`,success:`#2E7D32`,fontFamily:c,fontSize:14,borderRadius:4}),u=Object.freeze({type:`dark`,primary:`#4DABF5`,primaryContrast:`rgba(0, 0, 0, 0.87)`,secondary:`#436A93`,secondaryContrast:`#FFFFFF`,background:`#121212`,paper:`#121212`,text:`#FFFFFF`,textSecondary:`rgba(255, 255, 255, 0.7)`,divider:`rgba(255, 255, 255, 0.12)`,error:`#F44336`,warning:`#FFA726`,info:`#29B6F6`,success:`#66BB6A`,fontFamily:c,fontSize:14,borderRadius:4}),d=[`primary`,`primaryContrast`,`secondary`,`secondaryContrast`,`background`,`paper`,`text`,`textSecondary`,`divider`,`error`,`warning`,`info`,`success`,`fontFamily`],f=[`fontSize`,`borderRadius`];function p(e){return{...e===`dark`?u:l}}function m(e){if(!e||typeof e!=`object`)return p(typeof e==`string`?e:`light`);let t=e,n=p(typeof t.type==`string`?t.type:`light`);for(let e of d){let r=t[e];typeof r==`string`&&r.trim()&&(n[e]=r.trim())}for(let e of f){let r=t[e],i=typeof r==`string`?parseFloat(r):r;typeof i==`number`&&Number.isFinite(i)&&i>=0&&(n[e]=i)}return n}function h(e,t){return e.type===t.type&&d.every(n=>e[n]===t[n])&&f.every(n=>e[n]===t[n])}function g(e){return`--iob-${e.replace(/[A-Z]/g,e=>`-${e.toLowerCase()}`)}`}function _(e){let t={};for(let n of d)t[g(n)]=e[n];for(let n of f)t[g(n)]=`${e[n]}px`;return t[`color-scheme`]=e.type,t}var v={ok:{en:`OK`,"zh-cn":`确定`},cancel:{en:`Cancel`,de:`Abbrechen`,ru:`Отмена`,pt:`Cancelar`,nl:`Annuleren`,fr:`Annuler`,it:`Annulla`,es:`Cancelar`,pl:`Anuluj`,uk:`Скасувати`,"zh-cn":`取消`},close:{en:`Close`,de:`Schließen`,ru:`Закрыть`,pt:`Fechar`,nl:`Sluiten`,fr:`Fermer`,it:`Chiudi`,es:`Cerrar`,pl:`Zamknij`,uk:`Закрити`,"zh-cn":`关闭`}},ee=`
dialog {
    box-sizing: border-box;
    width: 480px;
    max-width: calc(100vw - 32px);
    max-height: calc(100vh - 32px);
    padding: 0;
    border: 0;
    border-radius: calc(var(--iob-border-radius) * 2);
    background: var(--iob-paper);
    color: var(--iob-text);
    font-family: var(--iob-font-family);
    font-size: var(--iob-font-size);
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
}
/* as the dialogs of MUI: a dark paper gets lighter the higher it lies */
dialog.dark { background-image: linear-gradient(rgba(255, 255, 255, 0.16), rgba(255, 255, 255, 0.16)); }
dialog::backdrop { background: rgba(0, 0, 0, 0.5); }
dialog:focus { outline: none; }
form { display: flex; flex-direction: column; height: 100%; max-height: inherit; margin: 0; }
header { display: flex; align-items: center; gap: 8px; padding: 12px 8px 12px 16px; font-size: 1.15em; font-weight: 500; }
header span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.body { flex: 1; min-height: 0; padding: 0 16px 16px; overflow: auto; display: flex; flex-direction: column; gap: 12px; }
footer { display: flex; justify-content: flex-end; gap: 8px; padding: 0 16px 16px; }
button { font: inherit; padding: 6px 16px; border-radius: var(--iob-border-radius); border: 1px solid var(--iob-primary); background: transparent; color: var(--iob-primary); cursor: pointer; }
button.primary { background: var(--iob-primary); color: var(--iob-primary-contrast); }
button.close { border: 0; padding: 2px 8px; font-size: 1.4em; line-height: 1; color: var(--iob-text-secondary); }
label { display: flex; flex-direction: column; gap: 4px; }
label.check { flex-direction: row; align-items: center; gap: 8px; }
input, select, textarea { font: inherit; accent-color: var(--iob-primary); }
.help { color: var(--iob-text-secondary); font-size: 0.85em; }
h3 { margin: 4px 0 0; font-size: 1em; }
p { margin: 0; }
hr { width: 100%; border: 0; border-top: 1px solid var(--iob-divider); margin: 0; }
[hidden] { display: none !important; }
`;function y(e){if(!e)return null;try{let t=Function(`data`,`return (${e});`);return e=>{try{return!!t(e)}catch{return!1}}}catch{return null}}function b(e){return typeof e==`string`?e:typeof e==`number`||typeof e==`boolean`?String(e):``}function te(e){let{input:t,setting:n}=e;if(t)return t instanceof HTMLInputElement&&t.type===`checkbox`?t.checked:t instanceof HTMLSelectElement?n.options?.[t.selectedIndex]?.value:t.value}function ne(e,n,r,i,a){let o={name:n,setting:r,box:e.createElement(`div`),hidden:y(r.hidden),disabled:y(r.disabled)},s=t(r.label,a);switch(r.type){case`header`:return o.box=e.createElement(`h3`),o.box.textContent=t(r.text,a)||s,o;case`staticText`:return o.box=e.createElement(`p`),o.box.textContent=t(r.text,a)||s,o;case`divider`:return o.box=e.createElement(`hr`),o}let c=e.createElement(`label`);o.box=c;let l=e.createElement(`span`);if(l.textContent=s||n,r.type===`checkbox`){let t=e.createElement(`input`);t.type=`checkbox`,t.checked=i===!0||i===`true`,c.className=`check`,c.append(t,l),o.input=t}else if(r.type===`select`){let n=e.createElement(`select`);for(let i of r.options||[]){let r=e.createElement(`option`);r.textContent=t(i.label,a),n.append(r)}let s=(r.options||[]).findIndex(e=>String(e.value)===b(i));n.selectedIndex=s===-1?0:s,c.append(l,n),o.input=n}else if(r.type===`text`&&(r.minRows||1)>1){let t=e.createElement(`textarea`);t.rows=r.minRows||2,t.value=b(i),c.append(l,t),o.input=t}else{let t=e.createElement(`input`),n=b(i);switch(r.type){case`number`:case`slider`:t.type=r.type===`slider`?`range`:`number`,r.min!==void 0&&(t.min=String(r.min)),r.max!==void 0&&(t.max=String(r.max)),t.step=r.step===void 0?`any`:String(r.step);break;case`password`:t.type=`password`;break;case`color`:t.type=!n||/^#[0-9a-f]{6}$/i.test(n)?`color`:`text`;break;default:t.type=`text`}if(t.value=n,t.type===`range`){let n=e.createElement(`output`);n.textContent=t.value,t.addEventListener(`input`,()=>n.textContent=t.value),l.append(`: `,n)}c.append(l,t),o.input=t}if(r.help){let n=e.createElement(`span`);n.className=`help`,n.textContent=t(r.help,a),c.append(n)}return o}function x(e,r={}){let i=r.lang||`en`,c=document,l=e=>v[e][i]||v[e].en||e,u=c.createElement(`div`);u.setAttribute(`data-iob-dialog`,``);let d=u.attachShadow({mode:`open`}),f=c.createElement(`style`);f.textContent=ee;let p=c.createElement(`dialog`),h=m(r.theme);p.className=h.type===`dark`?`dark`:``;for(let[e,t]of Object.entries(_(h)))p.style.setProperty(e,t);e.width&&(p.style.width=`${e.width}px`),e.height&&(p.style.height=`${e.height}px`);let g=c.createElement(`form`),y=c.createElement(`header`),b=c.createElement(`span`);b.textContent=t(e.title,i);let x=c.createElement(`button`);x.type=`button`,x.className=`close`,x.title=l(`close`),x.setAttribute(`aria-label`,l(`close`)),x.textContent=`×`,y.append(b,x);let S=c.createElement(`div`);return S.className=`body`,g.append(y,S),p.append(g),d.append(f,p),new Promise(r=>{let f=!1,m=e=>{f||(f=!0,p.open&&p.close(),u.remove(),r(e))};if(x.addEventListener(`click`,()=>m(null)),p.addEventListener(`close`,()=>m(null)),g.addEventListener(`submit`,e=>e.preventDefault()),s(e)){let r={},o=[];for(let[t,n]of Object.entries(e.form.items||{})){let r=e.data?.[t]??n.default,a=ne(c,t,n,r,i);o.push(a),S.append(a.box)}let s=()=>{for(let e of o)e.input&&(r[e.name]=te(e));return r},u=()=>{let e=s();for(let t of o)t.box.hidden=t.hidden?t.hidden(e):!1,t.input&&(t.input.disabled=t.disabled?t.disabled(e):!1)};g.addEventListener(`input`,u),g.addEventListener(`change`,u),u();let d=o.find(e=>e.input&&!e.box.hidden&&!e.input.disabled);d?.input&&(d.input.autofocus=!0);let f=c.createElement(`footer`),p=c.createElement(`button`);p.type=`button`,p.textContent=t(e.cancel,i)||l(`cancel`),p.addEventListener(`click`,()=>m(null));let h=c.createElement(`button`);h.type=`submit`,h.className=`primary`,h.textContent=t(e.ok,i)||l(`ok`),f.append(p,h),g.append(f),g.addEventListener(`submit`,()=>m(a(n(e.form),s())))}else S.append(e.element),p.addEventListener(o,e=>m(e.detail??null));c.body.append(u),p.showModal(),d.activeElement&&d.activeElement!==x||(p.tabIndex=-1,p.focus())})}function S(e){return[...new Set(e.filter(e=>typeof e==`string`&&!!e))]}var C=[`socket`,`dialogs`,`theme`,`editMode`,`settings`,`value`],w=class extends HTMLElement{states={};objects={};#e=null;#t={};#n=m(`light`);#r=!1;#i=null;#a=void 0;#o=null;#s=!1;#c=(e,t)=>{this.#o?.states.includes(e)&&(this.states[e]=t||null,this.#_())};#l=(e,t)=>{this.#o?.objects.includes(e)&&(this.objects[e]=t||null,this.#d())};get socket(){return this.#e}set socket(e){this.#e=e||null,this.#d()}get settings(){return this.#t}set settings(e){this.#t=e||{},this.#d()}get theme(){return this.#n}set theme(e){let t=m(e);h(t,this.#n)||(this.#n=t,this.#u(),this.#_())}get editMode(){return this.#r}set editMode(e){let t=!!e;t!==this.#r&&(this.#r=t,this.#_())}get dialogs(){return this.#i}set dialogs(e){this.#i=e||null}get value(){return this.#a}set value(e){e!==this.#a&&(this.#a=e,this.#_())}connectedCallback(){for(let e of C)if(Object.prototype.hasOwnProperty.call(this,e)){let t=this[e];delete this[e],this[e]=t}this.#u(),this.#d()}disconnectedCallback(){this.#g()}getStateIds(e){return[]}getObjectIds(e){return[]}get systemLang(){return this.#e?.systemLang||`en`}text(e){return t(e,this.systemLang)}setState(e,t){return this.#e&&!this.#r?this.#e.setState(e,t):Promise.resolve()}changeValue(e){return this.#r||this.emit(`iob-change`,e)?!1:(this.value=e,!0)}emit(e,t){return this.dispatchEvent(new CustomEvent(e,{detail:t,bubbles:!0,composed:!0,cancelable:!0}))}async openDialog(e){if(this.#r)return null;let t=this.#i?await this.#i.open(e):await x(e,{lang:this.systemLang,theme:this.#n});return s(e)?t&&typeof t==`object`?a(n(e.form),t):null:t??null}#u(){for(let[e,t]of Object.entries(_(this.#n)))this.style.setProperty(e,t)}#d(){if(!this.isConnected)return;let e=this.#e,t=e?S(this.getStateIds(this.#t)):[],n=e?S(this.getObjectIds(this.#t)):[];this.#o&&this.#o.socket!==e&&this.#g();let r=this.#o?.states||[],i=this.#o?.objects||[],a=r.filter(e=>!t.includes(e)),o=i.filter(e=>!n.includes(e)),s=t.filter(e=>!r.includes(e)),c=n.filter(e=>!i.includes(e));e&&a.length&&e.unsubscribeState(a,this.#c),e&&o.length&&this.#h(e,o);for(let e of a)delete this.states[e];for(let e of[...a,...o])!t.includes(e)&&!n.includes(e)&&delete this.objects[e];this.#o=e&&(t.length||n.length)?{socket:e,states:t,objects:n}:null,e&&s.length&&this.#p(e,s),e&&c.length&&this.#m(e,c),this.#_()}#f(e,t,n){return this.#o?.socket===e&&this.#o[t].includes(n)}#p(e,t){e.subscribeState(t,this.#c).catch(e=>console.warn(`<${this.localName}>: cannot subscribe ${t.join(`, `)}: ${e}`));for(let n of t)e.getState(n).then(t=>{this.#f(e,`states`,n)&&this.states[n]===void 0&&(this.states[n]=t||null,this.#_())}).catch(()=>{}),e.getObject(n).then(t=>{this.#f(e,`states`,n)&&!this.#f(e,`objects`,n)&&(this.objects[n]=t||null,this.#_())}).catch(()=>{})}#m(e,t){e.subscribeObject(t,this.#l).catch(e=>console.warn(`<${this.localName}>: cannot subscribe the objects ${t.join(`, `)}: ${e}`));for(let n of t)e.getObject(n).then(t=>{this.#f(e,`objects`,n)&&(this.objects[n]=t||null,this.#d())}).catch(()=>{})}#h(e,t){e.unsubscribeObject(t,this.#l).catch(()=>{})}#g(){if(this.#o){let{socket:e,states:t,objects:n}=this.#o;t.length&&e.unsubscribeState(t,this.#c),n.length&&this.#h(e,n),this.#o=null}this.states={},this.objects={}}#_(){this.#s||(this.#s=!0,queueMicrotask(()=>{this.#s=!1,this.isConnected&&this.render()}))}};function T(e,t){let n=typeof e==`string`?e:e.tag;customElements.get(n)||customElements.define(n,t)}var E={tag:`iob-onvif-camera`,file:`onvif-camera`,entry:`./src/camera.ts`},D=3e3,O=1e3,k=.5;function A(e){let t=/^(onvif\.\d+)\.([^.]+)/.exec(e||``);return t?{instance:t[1],id:t[2]}:null}function j(e,t,n){let r=document.createElement(e);return t&&(r.className=t),n.appendChild(r),r}var M={chooseCamera:`Choose a camera in the settings`,notCamera:`Not a camera of the onvif adapter`,loading:`Loading…`,inactive:`The onvif instance is not running`,notConnected:`The camera is not connected`,noPicture:`Cannot get the picture`,up:`Up`,down:`Down`,left:`Left`,right:`Right`,zoomIn:`Zoom in`,zoomOut:`Zoom out`,home:`Home position`,presets:`Preset…`,speed:`Speed`},re={en:M,de:{chooseCamera:`Kamera in den Einstellungen wählen`,notCamera:`Keine Kamera des Adapters onvif`,loading:`Wird geladen…`,inactive:`Die onvif-Instanz läuft nicht`,notConnected:`Die Kamera ist nicht verbunden`,noPicture:`Bild kann nicht geladen werden`,up:`Hoch`,down:`Runter`,left:`Links`,right:`Rechts`,zoomIn:`Hineinzoomen`,zoomOut:`Herauszoomen`,home:`Grundstellung`,presets:`Preset…`,speed:`Geschwindigkeit`},ru:{chooseCamera:`Выберите камеру в настройках`,notCamera:`Это не камера адаптера onvif`,loading:`Загрузка…`,inactive:`Экземпляр onvif не запущен`,notConnected:`Камера не подключена`,noPicture:`Не удаётся получить изображение`,up:`Вверх`,down:`Вниз`,left:`Влево`,right:`Вправо`,zoomIn:`Приблизить`,zoomOut:`Отдалить`,home:`Исходное положение`,presets:`Пресет…`,speed:`Скорость`},pt:{chooseCamera:`Escolha uma câmera nas configurações`,notCamera:`Não é uma câmera do adaptador onvif`,loading:`Carregando…`,inactive:`A instância onvif não está em execução`,notConnected:`A câmera não está conectada`,noPicture:`Não é possível obter a imagem`,up:`Para cima`,down:`Para baixo`,left:`Esquerda`,right:`Direita`,zoomIn:`Aproximar`,zoomOut:`Afastar`,home:`Posição inicial`,presets:`Predefinição…`,speed:`Velocidade`},nl:{chooseCamera:`Kies een camera in de instellingen`,notCamera:`Geen camera van de adapter onvif`,loading:`Laden…`,inactive:`De onvif-instantie draait niet`,notConnected:`De camera is niet verbonden`,noPicture:`Kan de afbeelding niet ophalen`,up:`Omhoog`,down:`Omlaag`,left:`Links`,right:`Rechts`,zoomIn:`Inzoomen`,zoomOut:`Uitzoomen`,home:`Beginpositie`,presets:`Preset…`,speed:`Snelheid`},fr:{chooseCamera:`Choisissez une caméra dans les paramètres`,notCamera:`Pas une caméra de l'adaptateur onvif`,loading:`Chargement…`,inactive:`L'instance onvif ne fonctionne pas`,notConnected:`La caméra n'est pas connectée`,noPicture:`Impossible d'obtenir l'image`,up:`Haut`,down:`Bas`,left:`Gauche`,right:`Droite`,zoomIn:`Zoom avant`,zoomOut:`Zoom arrière`,home:`Position initiale`,presets:`Préréglage…`,speed:`Vitesse`},it:{chooseCamera:`Scegli una telecamera nelle impostazioni`,notCamera:`Non è una telecamera dell'adattatore onvif`,loading:`Caricamento…`,inactive:`L'istanza onvif non è in esecuzione`,notConnected:`La telecamera non è connessa`,noPicture:`Impossibile ottenere l'immagine`,up:`Su`,down:`Giù`,left:`Sinistra`,right:`Destra`,zoomIn:`Ingrandisci`,zoomOut:`Riduci`,home:`Posizione iniziale`,presets:`Preset…`,speed:`Velocità`},es:{chooseCamera:`Elija una cámara en la configuración`,notCamera:`No es una cámara del adaptador onvif`,loading:`Cargando…`,inactive:`La instancia onvif no se está ejecutando`,notConnected:`La cámara no está conectada`,noPicture:`No se puede obtener la imagen`,up:`Arriba`,down:`Abajo`,left:`Izquierda`,right:`Derecha`,zoomIn:`Acercar`,zoomOut:`Alejar`,home:`Posición inicial`,presets:`Preajuste…`,speed:`Velocidad`},pl:{chooseCamera:`Wybierz kamerę w ustawieniach`,notCamera:`To nie jest kamera adaptera onvif`,loading:`Ładowanie…`,inactive:`Instancja onvif nie działa`,notConnected:`Kamera nie jest połączona`,noPicture:`Nie można pobrać obrazu`,up:`W górę`,down:`W dół`,left:`W lewo`,right:`W prawo`,zoomIn:`Przybliż`,zoomOut:`Oddal`,home:`Pozycja początkowa`,presets:`Preset…`,speed:`Prędkość`},uk:{chooseCamera:`Виберіть камеру в налаштуваннях`,notCamera:`Це не камера адаптера onvif`,loading:`Завантаження…`,inactive:`Екземпляр onvif не запущено`,notConnected:`Камера не підключена`,noPicture:`Не вдається отримати зображення`,up:`Вгору`,down:`Вниз`,left:`Ліворуч`,right:`Праворуч`,zoomIn:`Наблизити`,zoomOut:`Віддалити`,home:`Початкове положення`,presets:`Пресет…`,speed:`Швидкість`},"zh-cn":{chooseCamera:`请在设置中选择摄像机`,notCamera:`不是 onvif 适配器的摄像机`,loading:`加载中…`,inactive:`onvif 实例未运行`,notConnected:`摄像机未连接`,noPicture:`无法获取图像`,up:`上`,down:`下`,left:`左`,right:`右`,zoomIn:`放大`,zoomOut:`缩小`,home:`初始位置`,presets:`预置位…`,speed:`速度`}};function N(e,t){return re[e]?.[t]||M[t]}var P=`
.ptz {
    position: absolute;
    right: 6px;
    bottom: 6px;
    z-index: 1;
    display: flex;
    align-items: flex-end;
    gap: 4px;
    opacity: 0.75;
    transition: opacity 0.2s;
    user-select: none;
    -webkit-user-select: none;
}
.ptz:hover,
.ptz:focus-within,
.ptz.moving {
    opacity: 1;
}
.ptz[hidden] {
    display: none;
}
.pad {
    display: grid;
    grid-template-columns: repeat(3, var(--ptz-button));
    grid-template-rows: repeat(3, var(--ptz-button));
    gap: 2px;
}
.zoom,
.extra {
    display: flex;
    flex-direction: column;
    gap: 4px;
}
.ptz button {
    box-sizing: border-box;
    width: var(--ptz-button);
    height: var(--ptz-button);
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    border-radius: 50%;
    background: rgba(0, 0, 0, 0.5);
    /* a ring: the button shows on a dark picture too */
    box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.35);
    color: #fff;
    cursor: pointer;
    touch-action: none;
    -webkit-tap-highlight-color: transparent;
}
.ptz button:hover {
    background: rgba(0, 0, 0, 0.7);
}
.ptz button.active {
    background: var(--iob-primary, #1976d2);
    color: var(--iob-primary-contrast, #fff);
}
.ptz button:focus-visible,
.ptz select:focus-visible {
    outline: 2px solid var(--iob-primary, #1976d2);
    outline-offset: 1px;
}
.ptz button svg {
    width: 70%;
    height: 70%;
    fill: currentColor;
}
.ptz select,
.ptz input {
    box-sizing: border-box;
    max-width: 9em;
    font: inherit;
    font-size: 12px;
}
.ptz select {
    height: 26px;
    padding: 0 4px;
    border: none;
    border-radius: var(--iob-border-radius, 4px);
    background: rgba(0, 0, 0, 0.55);
    color: #fff;
}
.ptz select option {
    background: var(--iob-paper, #fff);
    color: var(--iob-text, #000);
}
.ptz select[hidden] {
    display: none;
}
.ptz input {
    width: 7em;
    accent-color: var(--iob-primary, #1976d2);
}
`,F=`
:host {
    display: block;
    width: 100%;
    height: 100%;
}
.box {
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    /* the size of the box does not depend on what is in it */
    container-type: size;
    --ptz-button: clamp(20px, 10cqmin, 34px);
}
.title {
    flex: none;
    padding: 0 0.4em 0.3em;
    font-size: clamp(11px, 7cqmin, 18px);
    font-weight: 600;
    line-height: 1.3;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
.title[hidden] {
    display: none;
}
.picture {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
    border-radius: calc(var(--iob-border-radius, 4px) * 2);
    background: color-mix(in srgb, currentColor 6%, transparent);
    -webkit-tap-highlight-color: transparent;
}
.picture.has-picture {
    background: transparent;
}
.picture.clickable {
    cursor: zoom-in;
}
.picture.edit {
    pointer-events: none;
}
.picture:focus-visible {
    outline: 2px solid var(--iob-primary, currentColor);
    outline-offset: -2px;
}
img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
}
img[hidden] {
    display: none;
}
.hint {
    position: absolute;
    inset: 0;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.4em;
    padding: 0.6em;
    text-align: center;
    font-size: clamp(11px, 5.5cqmin, 15px);
    color: var(--iob-text-secondary, inherit);
    overflow: hidden;
    overflow-wrap: anywhere;
}
.hint[hidden] {
    display: none;
}
/* over a picture that is not current any more */
.hint.over {
    background: color-mix(in srgb, var(--iob-paper, #fff) 72%, transparent);
    color: var(--iob-text, inherit);
}
.hint.error {
    color: var(--iob-error, #f44336);
}
.hint svg {
    width: clamp(20px, 14cqmin, 44px);
    height: clamp(20px, 14cqmin, 44px);
    fill: currentColor;
    opacity: 0.6;
    flex: none;
}
${P}
/* a small box: no room for the controls, the dialog has them */
@container (max-width: 159px) {
    .ptz {
        display: none;
    }
}
@container (max-height: 119px) {
    .ptz {
        display: none;
    }
}
@container (max-width: 279px) {
    .ptz .extra {
        display: none;
    }
}
`,I=`
:host {
    display: block;
    outline: none;
}
.full {
    position: relative;
    min-height: 120px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--iob-text, inherit);
    --ptz-button: 40px;
}
img {
    display: block;
    max-width: 100%;
    max-height: 75vh;
    margin: 0 auto;
    object-fit: contain;
}
img[hidden] {
    display: none;
}
.hint {
    padding: 1em;
    text-align: center;
    color: var(--iob-text-secondary, inherit);
}
.hint[hidden] {
    display: none;
}
.hint.over {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    background: color-mix(in srgb, var(--iob-paper, #fff) 72%, transparent);
    color: var(--iob-text, inherit);
}
.hint.error {
    color: var(--iob-error, #f44336);
}
${P}
.ptz {
    right: 10px;
    bottom: 10px;
}
`;function L(e){return`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${e}"/></svg>`}var R=L(`M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z`),z={up:L(`M7.41 15.41 12 10.83l4.59 4.58L18 14l-6-6-6 6z`),down:L(`M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z`),left:L(`M15.41 16.59 10.83 12l4.58-4.59L14 6l-6 6 6 6z`),right:L(`M8.59 16.59 13.17 12 8.59 7.41 10 6l6 6-6 6z`),home:L(`M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z`),zoomIn:L(`M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z`),zoomOut:L(`M19 13H5v-2h14v2z`)},B={up:[0,1,0],down:[0,-1,0],left:[-1,0,0],right:[1,0,0],zoomIn:[0,0,1],zoomOut:[0,0,-1]},V={ArrowUp:`up`,ArrowDown:`down`,ArrowLeft:`left`,ArrowRight:`right`,"+":`zoomIn`,"-":`zoomOut`};function H(e,t,n){let r=j(`button`,``,e);return r.type=`button`,r.title=n,r.setAttribute(`aria-label`,n),r.innerHTML=z[t],r.addEventListener(`contextmenu`,e=>e.preventDefault()),r}var U=class{element;#e;#t;#n=null;#r;#i=null;#a;#o=!0;constructor(e,t){this.#e=t;let n=t.word;this.element=j(`div`,`ptz`,e);for(let e of[`click`,`dblclick`,`keydown`,`keyup`,`pointerdown`])this.element.addEventListener(e,e=>e.stopPropagation());let r=j(`div`,`pad`,this.element),i;for(let e of[``,`up`,``,`left`,`home`,`right`,``,`down`,``])e?e===`home`?(i=H(r,e,n(`home`)),i.addEventListener(`click`,()=>this.#l())):this.#s(r,e,n(e)):j(`span`,``,r);this.#a=i;let a=j(`div`,`zoom`,this.element);this.#s(a,`zoomIn`,n(`zoomIn`)),this.#s(a,`zoomOut`,n(`zoomOut`));let o=j(`div`,`extra`,this.element);if(t.full){let e=j(`input`,``,o);e.type=`range`,e.min=`0.1`,e.max=`1`,e.step=`0.1`,e.value=String(k),e.title=n(`speed`),e.setAttribute(`aria-label`,n(`speed`)),this.#n=e}this.#t=j(`select`,``,o),this.#t.title=n(`presets`),this.#t.setAttribute(`aria-label`,n(`presets`)),this.#t.hidden=!0;let s=j(`option`,``,this.#t);s.value=``,s.textContent=n(`presets`),this.#t.addEventListener(`change`,()=>{let e=this.#t.value;this.#t.value=``,e&&this.#u({action:`preset`,preset:e})})}get moving(){return this.#r!==void 0}setPresets(e){this.#t.length=1;for(let t of e){let e=j(`option`,``,this.#t);e.value=t.token,e.textContent=t.name}this.#t.hidden=!e.length}setHome(e){this.#o=e,this.#a.style.visibility=e?``:`hidden`}stop(e=!0){this.#r!==void 0&&(clearInterval(this.#r),this.#r=void 0,this.#i?.classList.remove(`active`),this.#i=null,this.element.classList.remove(`moving`),e&&this.#u({action:`stop`}))}handleKey(e,t){let n=V[e.key];return n?(e.preventDefault(),t?e.repeat||this.#c(n,null):this.stop(),!0):t&&e.key===`Home`&&this.#o?(e.preventDefault(),this.#l(),!0):!1}destroy(){this.stop(),this.element.remove()}#s(e,t,n){let r=H(e,t,n);r.addEventListener(`pointerdown`,e=>{if(e.button===0){e.preventDefault(),this.#c(t,r);try{r.setPointerCapture?.(e.pointerId)}catch{}}});let i=()=>this.stop();r.addEventListener(`pointerup`,i),r.addEventListener(`pointercancel`,i),r.addEventListener(`lostpointercapture`,i),r.addEventListener(`keydown`,e=>{e.key!==`Enter`&&e.key!==` `||e.repeat||(e.preventDefault(),this.#c(t,r))}),r.addEventListener(`keyup`,e=>{(e.key===`Enter`||e.key===` `)&&this.stop()}),r.addEventListener(`blur`,i)}#c(e,t){this.stop(!1);let n=Number(this.#n?.value)||.5,[r,i,a]=B[e].map(e=>Math.round(e*n*100)/100),o=()=>void this.#u({action:`move`,x:r,y:i,zoom:a,time:O});o(),this.#r=setInterval(o,400),this.#i=t,t?.classList.add(`active`),this.element.classList.add(`moving`)}#l(){this.#o&&this.#u({action:`home`})}async#u(e){let t=await this.#e.send(e);t?.error&&this.#e.onError(t.error)}},W=`onvif-picture-click`,G=2e4,K=4e3,q=1e3;async function J(e,t){let n,r=new Promise((e,t)=>{n=setTimeout(()=>t(/* @__PURE__ */ Error(``)),G)});try{let n=await Promise.race([e.sendTo(t.instance,`getSnapshotDataUrl`,{id:t.id}),r]);if(typeof n==`string`&&n.startsWith(`data:image/`))return n;throw Error(``)}finally{clearTimeout(n)}}var Y=class{#e;#t;#n;#r;#i;#a=!1;constructor(e,t,n,r){this.#e=e,this.#t=t,this.#n=n,this.#r=r,this.#o()}stop(){this.#a=!0,clearTimeout(this.#i)}async#o(){let e;try{e={picture:await J(this.#e,this.#t)}}catch(t){e={error:t instanceof Error?t.message:String(t)}}this.#a||this.#r(e),this.#a||(this.#i=setTimeout(()=>void this.#o(),this.#n))}};function X(e){return`system.adapter.${e.instance}.alive`}function Z(e){return`${e.instance}.${e.id}.connection`}function Q(e){return`${e.instance}.${e.id}.remote.ptzLeft`}function $(e,t){return Math.max(100,Number(e)||t)}var ie=class extends w{#e;#t;#n;#r;#i;#a=null;#o=``;#s=null;#c=``;#l=``;#u=``;#d=``;#f=``;#p;#m=null;#h=``;#g=[];#_=``;#v=!0;#y=null;#b=null;#x=!0;#S=null;constructor(){super();let e=this.attachShadow({mode:`open`});j(`style`,``,e).textContent=F;let t=j(`div`,`box`,e);this.#e=j(`div`,`title`,t),this.#e.hidden=!0,this.#t=j(`div`,`picture`,t),this.#n=j(`img`,``,this.#t),this.#n.alt=``,this.#n.hidden=!0,this.#r=j(`div`,`hint`,this.#t),this.#r.hidden=!0,j(`span`,``,this.#r).innerHTML=R,this.#i=j(`span`,``,this.#r),this.#t.addEventListener(`click`,()=>this.#M()),this.#t.addEventListener(`keydown`,e=>{e.key===`Enter`||e.key===` `?(e.preventDefault(),this.#M()):this.#m?.handleKey(e,!0)}),this.#t.addEventListener(`keyup`,e=>this.#m?.handleKey(e,!1)),this.#t.addEventListener(`blur`,()=>this.#m?.stop())}connectedCallback(){super.connectedCallback(),document.addEventListener(`visibilitychange`,this.#C),window.addEventListener(`blur`,this.#w),typeof IntersectionObserver<`u`&&(this.#S=new IntersectionObserver(e=>{let t=e.some(e=>e.isIntersecting);t!==this.#x&&(this.#x=t,this.render())}),this.#S.observe(this))}disconnectedCallback(){super.disconnectedCallback(),document.removeEventListener(`visibilitychange`,this.#C),window.removeEventListener(`blur`,this.#w),this.#S?.disconnect(),this.#S=null,this.#x=!0,this.#j(),this.#m?.stop(),clearTimeout(this.#p),this.#f=``,queueMicrotask(()=>{!this.isConnected&&this.#y&&this.#y.dispatchEvent(new CustomEvent(o,{detail:null,bubbles:!0,composed:!0}))})}getStateIds(e){let t=A(e.camera);return t?[X(t),Z(t)]:[]}getObjectIds(e){let t=A(e.camera);return t?[Q(t)]:[]}render(){if(!this.isConnected)return;let e=this.settings,t=A(e.camera),n=e=>N(this.systemLang,e),r=t?`${t.instance}.${t.id}`:``;r!==this.#l&&(this.#c=``,this.#d=``,this.#l=r);let i=t?this.states[X(t)]:void 0,a=t?this.states[Z(t)]:void 0,o=``,s=!1,c=!1;e.camera?t?i!==void 0&&!i?.val?o=n(`inactive`):a?.val===!1?o=n(`notConnected`):(c=!0,this.#f||this.#d?(o=this.#f||this.#d,s=!0):this.#c||(o=n(`loading`))):o=n(`notCamera`):o=n(`chooseCamera`),this.#A(c?t:null,$(e.pollingInterval,D)),this.#e.textContent=e.title||``,this.#e.hidden=!e.title;let l=!!t&&!this.editMode;this.#t.classList.toggle(`clickable`,l),this.#t.classList.toggle(`edit`,this.editMode),this.#t.classList.toggle(`has-picture`,!!this.#c),l?(this.#t.setAttribute(`role`,`button`),this.#t.tabIndex=0,this.#t.setAttribute(`aria-label`,e.title||t.id)):(this.#t.removeAttribute(`role`),this.#t.removeAttribute(`tabindex`),this.#t.removeAttribute(`aria-label`)),this.#c!==this.#u&&(this.#u=this.#c,this.#c?this.#n.src=this.#c:this.#n.removeAttribute(`src`)),this.#n.hidden=!this.#c,this.#n.alt=e.title||t?.id||``,this.#r.hidden=!o,this.#i.textContent=o,this.#r.classList.toggle(`over`,!!o&&!!this.#c),this.#r.classList.toggle(`error`,s),this.#E(t,c,e.ptz!==!1)}#C=()=>{document.visibilityState===`hidden`&&this.#m?.stop(),this.render()};#w=()=>this.#m?.stop();#T(e){return!!e&&!!this.objects[Q(e)]}#E(e,t,n){let r=this.#T(e)?e:null,i=r?`${r.instance}.${r.id}`:``;if(i!==this.#h&&(this.#m?.destroy(),this.#m=null,this.#h=i,r&&(this.#m=this.#D(this.#t,r,!1))),this.#m){let e=t&&n;e||this.#m.stop(),this.#m.element.hidden=!e}this.#k(t?r:null)}#D(e,t,n,r){let i=new U(e,{full:n,word:e=>N(this.systemLang,e),send:this.#O(t),onError:r||(e=>{clearTimeout(this.#p),this.#f=e,this.#p=setTimeout(()=>{this.#f=``,this.render()},K),this.render()})});return i.setPresets(this.#g),i.setHome(this.#v),i}#O(e){return async t=>{let n=this.socket;if(!n||this.editMode)return null;try{return await n.sendTo(e.instance,`ptz`,{...t,id:e.id})}catch(e){return{error:e instanceof Error?e.message:String(e)}}}}#k(e){let t=e?`${e.instance}.${e.id}`:``,n=this.socket;if(!(t===this.#_||e&&!n)){this.#_=t,this.#g=[],this.#v=!0;for(let e of[this.#m,this.#b])e?.setPresets([]),e?.setHome(!0);e&&n&&n.sendTo(e.instance,`ptz`,{action:`presets`,id:e.id}).then(e=>{if(this.#_===t&&Array.isArray(e?.result)){this.#g=e.result,this.#v=e.home!==!1;for(let e of[this.#m,this.#b])e?.setPresets(this.#g),e?.setHome(this.#v)}},()=>void 0)}}#A(e,t){let n=this.socket,r=!!e&&!!n&&this.#x&&document.visibilityState!==`hidden`&&!this.#y,i=r?JSON.stringify({camera:e,interval:t}):``;(i!==this.#o||i&&n!==this.#s)&&(this.#j(),r&&e&&n&&(this.#o=i,this.#s=n,this.#a=new Y(n,e,t,e=>{e.picture===void 0?this.#d=e.error||N(this.systemLang,`noPicture`):(this.#c=e.picture,this.#d=``),this.render()})))}#j(){this.#a?.stop(),this.#a=null,this.#o=``,this.#s=null}#M(){let e=this.settings,t=A(e.camera),n=this.socket;if(!t||!n||this.editMode||this.#y||!this.emit(`onvif-picture-click`,{instance:t.instance,id:t.id}))return;this.#m?.stop();let r=document.createElement(`div`);for(let[e,t]of Object.entries(_(this.theme)))r.style.setProperty(e,t);r.tabIndex=0;let i=r.attachShadow({mode:`open`});j(`style`,``,i).textContent=I;let a=j(`div`,`full`,i),o=j(`img`,``,a);o.alt=e.title||t.id;let s=j(`div`,`hint`,a),c=this.#c,l=``,u=``,d,f=()=>{c&&o.getAttribute(`src`)!==c&&(o.src=c),o.hidden=!c;let e=u||l,t=e||(c?``:N(this.systemLang,`loading`));s.textContent=t,s.hidden=!t,s.classList.toggle(`over`,!!t&&!!c),s.classList.toggle(`error`,!!e)};f();let p=this.#T(t)?this.#D(a,t,!0,e=>{clearTimeout(d),u=e,d=setTimeout(()=>{u=``,f()},K),f()}):null;p&&(r.addEventListener(`keydown`,e=>p.handleKey(e,!0)),r.addEventListener(`keyup`,e=>p.handleKey(e,!1)),r.addEventListener(`focusout`,e=>{r.contains(e.relatedTarget)||p.stop()}),setTimeout(()=>r.focus({preventScroll:!0}),0)),this.#y=r,this.#b=p,this.render();let m=new Y(n,t,$(e.pollingIntervalFull,300),e=>{e.picture===void 0?l=e.error||N(this.systemLang,`noPicture`):(c=e.picture,this.#c=e.picture,this.#d=``,l=``),f()});this.openDialog({title:e.title||t.id,element:r,width:q}).catch(()=>null).finally(()=>{m.stop(),p?.destroy(),clearTimeout(d),this.#y===r&&(this.#y=null,this.#b=null),this.render()})}};T(E.tag,ie);export{W as CLICK_EVENT};