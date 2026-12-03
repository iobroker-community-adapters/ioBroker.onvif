/**
 * The words of the manifest in the languages of ioBroker. Read by the build only (`manifest.ts`), so its imports
 * carry their extension.
 */
import type { WebComponentText } from '@iobroker/web-components';

import { LANGUAGES, type Language } from './i18n.ts';

const EN = {
    name: 'ONVIF camera',
    description: 'Picture of an ONVIF camera, big on a click; with pan, tilt and zoom for a PTZ camera',
    camera: 'Camera',
    cameraHelp: 'Select the device of the camera, e.g. onvif.0.192_168_1_10_80',
    title: 'Name',
    titleHelp: 'Shown above the picture; empty: no title',
    pollingInterval: 'Polling interval (ms)',
    pollingIntervalHelp: 'How long after a picture the next one is requested',
    pollingIntervalFull: 'Polling interval in the dialog (ms)',
    ptz: 'PTZ controls on the picture',
    ptzHelp: 'Only for a camera that can pan, tilt or zoom; the dialog has them always',
};

export type ManifestWordKey = keyof typeof EN;

const WORDS: Record<Language, Record<ManifestWordKey, string>> = {
    en: EN,
    de: {
        name: 'ONVIF-Kamera',
        description: 'Bild einer ONVIF-Kamera, groß per Klick; mit Schwenken, Neigen und Zoom bei einer PTZ-Kamera',
        camera: 'Kamera',
        cameraHelp: 'Gerät der Kamera auswählen, z. B. onvif.0.192_168_1_10_80',
        title: 'Name',
        titleHelp: 'Wird über dem Bild angezeigt; leer: kein Titel',
        pollingInterval: 'Abrufintervall (ms)',
        pollingIntervalHelp: 'Wie lange nach einem Bild das nächste angefordert wird',
        pollingIntervalFull: 'Abrufintervall im Dialog (ms)',
        ptz: 'PTZ-Steuerung auf dem Bild',
        ptzHelp: 'Nur bei einer Kamera, die schwenken, neigen oder zoomen kann; der Dialog hat sie immer',
    },
    ru: {
        name: 'Камера ONVIF',
        description: 'Изображение камеры ONVIF, крупно по щелчку; с поворотом, наклоном и зумом для PTZ-камеры',
        camera: 'Камера',
        cameraHelp: 'Выберите устройство камеры, например onvif.0.192_168_1_10_80',
        title: 'Название',
        titleHelp: 'Показывается над изображением; пусто: без заголовка',
        pollingInterval: 'Интервал опроса (мс)',
        pollingIntervalHelp: 'Через сколько после изображения запрашивается следующее',
        pollingIntervalFull: 'Интервал опроса в диалоге (мс)',
        ptz: 'Управление PTZ на изображении',
        ptzHelp: 'Только для камеры с поворотом, наклоном или зумом; в диалоге оно есть всегда',
    },
    pt: {
        name: 'Câmera ONVIF',
        description: 'Imagem de uma câmera ONVIF, ampliada com um clique; com pan, tilt e zoom numa câmera PTZ',
        camera: 'Câmera',
        cameraHelp: 'Selecione o dispositivo da câmera, ex. onvif.0.192_168_1_10_80',
        title: 'Nome',
        titleHelp: 'Mostrado acima da imagem; vazio: sem título',
        pollingInterval: 'Intervalo de consulta (ms)',
        pollingIntervalHelp: 'Quanto tempo depois de uma imagem a próxima é solicitada',
        pollingIntervalFull: 'Intervalo de consulta no diálogo (ms)',
        ptz: 'Controles PTZ na imagem',
        ptzHelp: 'Só para uma câmera que faz pan, tilt ou zoom; o diálogo tem-nos sempre',
    },
    nl: {
        name: 'ONVIF-camera',
        description: 'Beeld van een ONVIF-camera, groot met een klik; met pan, tilt en zoom bij een PTZ-camera',
        camera: 'Camera',
        cameraHelp: 'Kies het apparaat van de camera, bijv. onvif.0.192_168_1_10_80',
        title: 'Naam',
        titleHelp: 'Wordt boven de afbeelding getoond; leeg: geen titel',
        pollingInterval: 'Pollinginterval (ms)',
        pollingIntervalHelp: 'Hoe lang na een afbeelding de volgende wordt opgevraagd',
        pollingIntervalFull: 'Pollinginterval in het dialoogvenster (ms)',
        ptz: 'PTZ-bediening op het beeld',
        ptzHelp: 'Alleen bij een camera die kan pannen, kantelen of zoomen; het dialoogvenster heeft ze altijd',
    },
    fr: {
        name: 'Caméra ONVIF',
        description:
            "Image d'une caméra ONVIF, en grand d'un clic ; avec orientation, inclinaison et zoom pour une caméra PTZ",
        camera: 'Caméra',
        cameraHelp: "Sélectionnez l'appareil de la caméra, p. ex. onvif.0.192_168_1_10_80",
        title: 'Nom',
        titleHelp: "Affiché au-dessus de l'image ; vide : pas de titre",
        pollingInterval: 'Intervalle de scrutation (ms)',
        pollingIntervalHelp: 'Combien de temps après une image la suivante est demandée',
        pollingIntervalFull: 'Intervalle de scrutation dans la boîte de dialogue (ms)',
        ptz: "Commandes PTZ sur l'image",
        ptzHelp:
            "Seulement pour une caméra qui peut pivoter, s'incliner ou zoomer ; la boîte de dialogue les a toujours",
    },
    it: {
        name: 'Telecamera ONVIF',
        description:
            'Immagine di una telecamera ONVIF, grande con un clic; con pan, tilt e zoom per una telecamera PTZ',
        camera: 'Telecamera',
        cameraHelp: 'Seleziona il dispositivo della telecamera, es. onvif.0.192_168_1_10_80',
        title: 'Nome',
        titleHelp: "Mostrato sopra l'immagine; vuoto: nessun titolo",
        pollingInterval: 'Intervallo di polling (ms)',
        pollingIntervalHelp: "Quanto tempo dopo un'immagine viene richiesta la successiva",
        pollingIntervalFull: 'Intervallo di polling nella finestra di dialogo (ms)',
        ptz: "Comandi PTZ sull'immagine",
        ptzHelp: 'Solo per una telecamera che può ruotare, inclinarsi o zoomare; la finestra di dialogo li ha sempre',
    },
    es: {
        name: 'Cámara ONVIF',
        description:
            'Imagen de una cámara ONVIF, en grande con un clic; con giro, inclinación y zoom en una cámara PTZ',
        camera: 'Cámara',
        cameraHelp: 'Seleccione el dispositivo de la cámara, p. ej. onvif.0.192_168_1_10_80',
        title: 'Nombre',
        titleHelp: 'Se muestra encima de la imagen; vacío: sin título',
        pollingInterval: 'Intervalo de sondeo (ms)',
        pollingIntervalHelp: 'Cuánto tiempo después de una imagen se solicita la siguiente',
        pollingIntervalFull: 'Intervalo de sondeo en el diálogo (ms)',
        ptz: 'Controles PTZ sobre la imagen',
        ptzHelp: 'Solo para una cámara que puede girar, inclinarse o hacer zoom; el diálogo los tiene siempre',
    },
    pl: {
        name: 'Kamera ONVIF',
        description: 'Obraz z kamery ONVIF, powiększony kliknięciem; z obrotem, pochyleniem i zoomem dla kamery PTZ',
        camera: 'Kamera',
        cameraHelp: 'Wybierz urządzenie kamery, np. onvif.0.192_168_1_10_80',
        title: 'Nazwa',
        titleHelp: 'Wyświetlana nad obrazem; puste: bez tytułu',
        pollingInterval: 'Interwał odpytywania (ms)',
        pollingIntervalHelp: 'Jak długo po obrazie pobierany jest następny',
        pollingIntervalFull: 'Interwał odpytywania w oknie dialogowym (ms)',
        ptz: 'Sterowanie PTZ na obrazie',
        ptzHelp: 'Tylko dla kamery, która może się obracać, pochylać lub zoomować; okno dialogowe ma je zawsze',
    },
    uk: {
        name: 'Камера ONVIF',
        description: 'Зображення камери ONVIF, велике за клацанням; з поворотом, нахилом і зумом для PTZ-камери',
        camera: 'Камера',
        cameraHelp: 'Виберіть пристрій камери, напр. onvif.0.192_168_1_10_80',
        title: 'Назва',
        titleHelp: 'Показується над зображенням; порожньо: без заголовка',
        pollingInterval: 'Інтервал опитування (мс)',
        pollingIntervalHelp: 'Через скільки після зображення запитується наступне',
        pollingIntervalFull: 'Інтервал опитування в діалозі (мс)',
        ptz: 'Керування PTZ на зображенні',
        ptzHelp: 'Лише для камери з поворотом, нахилом або зумом; у діалозі воно є завжди',
    },
    'zh-cn': {
        name: 'ONVIF 摄像机',
        description: 'ONVIF 摄像机的画面，点击放大；PTZ 摄像机可平移、倾斜和变焦',
        camera: '摄像机',
        cameraHelp: '选择摄像机的设备，例如 onvif.0.192_168_1_10_80',
        title: '名称',
        titleHelp: '显示在图像上方；为空时不显示标题',
        pollingInterval: '轮询间隔 (毫秒)',
        pollingIntervalHelp: '一张图像之后多久请求下一张',
        pollingIntervalFull: '对话框中的轮询间隔 (毫秒)',
        ptz: '图像上的 PTZ 控制',
        ptzHelp: '仅适用于可平移、倾斜或变焦的摄像机；对话框中始终显示',
    },
};

/**
 * A word in every language
 *
 * @param key the word
 */
export function getTexts(key: ManifestWordKey): WebComponentText {
    const texts: Record<string, string> = {};
    for (const lang of LANGUAGES) {
        texts[lang] = WORDS[lang][key] || EN[key];
    }
    return texts as WebComponentText;
}
