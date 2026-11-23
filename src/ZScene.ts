import { DropShadowFilter } from "pixi-filters";
import * as PIXI from "pixi.js";
import { FillGradient } from "pixi.js";
import { ZButton } from "./ZButton";
import { ZContainer } from "./ZContainer";
import { ZTimeline } from "./ZTimeline";
import {
    InstanceData,
    SceneData,
    TemplateData,
    AnimTrackData,
    TextData,
    BaseAssetData,
    SpriteData,
    SpineData,
    ParticleData,
    TextInputData,
    NineSliceData,
    BitmapFontLocked,
    AnimatedSpriteData,
} from "./SceneData";
import { ZState } from "./ZState";
import { ZToggle } from "./ZToggle";
import { ZSlider } from "./ZSlider";
import { ZScroll } from "./ZScroll";
import { ZTextInput } from "./ZTextInput";
import { ZNineSlice } from "./ZNineSlice";
import { ZSpine } from "./ZSpine";
import { Spine } from "@esotericsoftware/spine-pixi-v8";

/** Locally-defined progress callback type (removed from pixi.js v8 exports). */
export type ProgressCallback = (progress: number) => void;

export type AssetType =
    | "btn"
    | "asset"
    | "state"
    | "toggle"
    | "none"
    | "slider"
    | "scrollBar"
    | "fullScreen"
    | "animation";

/**
 * Represents a scene in the application, managing its assets, layout, and lifecycle.
 * Handles loading, resizing, and instantiation of scene elements using PIXI.js v8.
 */
export class ZScene {
    static assetTypes: Map<AssetType, any> = new Map([
        ["btn", ZButton],
        ["asset", ZContainer],
        ["state", ZState],
        ["toggle", ZToggle],
        ["slider", ZSlider],
        ["scrollBar", ZScroll],
        ["fullScreen", ZContainer],
        ["animation", ZTimeline],
    ]);

    /** The base path for assets used in the scene, set during loading. */
    private assetBasePath: string = "";
    /** The loaded PIXI spritesheet for the scene, or null if not loaded. */
    private scene: PIXI.Spritesheet | { textures: Record<string, PIXI.Texture>; data?: any } | null = null;
    /** Full-path aliases for individually-loaded images (non-atlas scenes). */
    private _imageAliases: string[] | null = null;
    /** The root container for all scene display objects. */
    private _sceneStage: ZContainer = new ZContainer();
    /** The data describing the scene's structure, assets, and templates. */
    private data!: SceneData;
    /** A map of containers that should be resized when the scene resizes. */
    private resizeMap: Map<ZContainer | ZNineSlice, boolean> = new Map();
    /** Static map of all instantiated scenes by their ID. */
    private static Map: Map<string, ZScene> = new Map();
    /** The unique identifier for this scene. */
    private sceneId: string;
    /** The current orientation of the scene. */
    private orientation: "landscape" | "portrait" = "portrait";
    /** The current scene asset name / URL, used for unloading. */
    private sceneName: string | null = null;

    /** Returns the root `ZContainer` that all scene display objects are added to. */
    public get sceneStage(): ZContainer {
        return this._sceneStage;
    }

    constructor(_sceneId: string) {
        this.sceneId = _sceneId;
        this.setOrientation();
        ZScene.Map.set(_sceneId, this);
    }

    public setOrientation(): void {
        this.orientation =
            window.innerWidth > window.innerHeight ? "landscape" : "portrait";
    }

    public static getSceneById(sceneId: string): ZScene | undefined {
        return ZScene.Map.get(sceneId);
    }

    loadStage(globalStage: PIXI.Container, loadChildren: boolean = true): void {
        this.resize(window.innerWidth, window.innerHeight);
        const stageAssets = this.data.stage;
        const children = stageAssets?.children;
        if (children && loadChildren) {
            for (let i = 0; i < children.length; i++) {
                const child = children[i] as InstanceData;
                if (child.guide) continue;
                const tempName = child.name;
                const mc: ZContainer | undefined = this.spawn(tempName);
                if (mc) {
                    mc.setInstanceData(child as InstanceData, this.orientation);
                    this.addToResizeMap(mc);
                    this._sceneStage.addChild(mc);
                    (this._sceneStage as any)[mc.name] = mc;
                }
            }
        }
        globalStage.addChild(this._sceneStage);
        this.resize(window.innerWidth, window.innerHeight);
    }

    public addToResizeMap(mc: ZContainer | ZNineSlice): void {
        this.resizeMap.set(mc, true);
    }

    public removeFromResizeMap(mc: ZContainer): void {
        this.resizeMap.delete(mc);
    }

    public getInnerDimensions(): { width: number; height: number } {
        let baseWidth = this.data.resolution.x;
        let baseHeight = this.data.resolution.y;
        if (this.orientation === "portrait") {
            baseWidth = this.data.resolution.y;
            baseHeight = this.data.resolution.x;
        }
        return { width: baseWidth, height: baseHeight };
    }

    public resize(width: number, height: number): void {
        if (this.data && this.data.resolution) {
            this.setOrientation();
            let baseWidth = this.data.resolution.x;
            let baseHeight = this.data.resolution.y;
            if (this.orientation === "portrait") {
                baseWidth = this.data.resolution.y;
                baseHeight = this.data.resolution.x;
            }
            const scaleX = width / baseWidth;
            const scaleY = height / baseHeight;
            const scale = Math.min(scaleX, scaleY);
            this._sceneStage.scale.x = scale;
            this._sceneStage.scale.y = scale;
            this._sceneStage.x = (width - baseWidth * scale) / 2;
            this._sceneStage.y = (height - baseHeight * scale) / 2;
            for (const [mc] of this.resizeMap) {
                mc.resize(width, height, this.orientation);
            }
        }
    }

    public get sceneWidth(): number {
        let baseWidth = this.data.resolution.x;
        if (this.orientation === "portrait") {
            baseWidth = this.data.resolution.y;
        }
        return baseWidth;
    }

    public get sceneHeight(): number {
        let baseHeight = this.data.resolution.y;
        if (this.orientation === "portrait") {
            baseHeight = this.data.resolution.x;
        }
        return baseHeight;
    }

    async load(
        assetBasePath: string,
        _loadCompleteFnctn: Function,
        _updateProgressFnctn?: ProgressCallback
    ): Promise<void> {
        this.assetBasePath = assetBasePath;
        const placementsUrl: string =
            assetBasePath + "placements.json?rnd=" + Math.random();
        fetch(placementsUrl)
            .then((response) => {
                if (!response.ok) {
                    throw new Error(`HTTP error! Status: ${response.status}`);
                }
                return response.json();
            })
            .then((placemenisObj) => {
                this.loadAssets(
                    assetBasePath,
                    placemenisObj,
                    _loadCompleteFnctn,
                    _updateProgressFnctn
                );
            })
            .catch((_error) => {
                // handle gracefully
            });
    }

    async destroy(): Promise<void> {
        const spritesheet = this.scene;
        if (spritesheet && typeof (spritesheet as any).parse === 'function') {
            // Atlas scene
            const atlas = spritesheet as PIXI.Spritesheet;
            await atlas.parse();
            for (const textureName in atlas.textures) {
                atlas.textures[textureName].destroy();
            }
            // PIXI v8: destroy the spritesheet (no baseTexture property)
            // no need to loop and destroy in Pixi*
            //atlas.destroy(true);
            await PIXI.Assets.unload(this.sceneName!);
        } else if (this._imageAliases) {
            // Non-atlas scene: destroy textures and unload each individual image by its full-path alias
            if (this.scene) {
                for (const textureName in this.scene.textures) {
                    try { this.scene.textures[textureName].destroy(true); } catch (_) { /* already destroyed */ }
                }
            }
            for (const alias of this._imageAliases) {
                try { await PIXI.Assets.unload(alias); } catch (_) { /* already unloaded or missing */ }
            }
            this._imageAliases = null;
        }
        this.scene = null;
        this._sceneStage.destroy({ children: true });
        this.resizeMap.clear();
    }

    async loadAssets(
        assetBasePath: string,
        placemenisObj: SceneData,
        _loadCompleteFnctn: Function,
        _updateProgressFnctn?: ProgressCallback
    ): Promise<void> {
        const _jsonPath: string =
            assetBasePath + "ta.json?rnd=" + Math.random();
        let isAtlas = placemenisObj.atlas;
        if (isAtlas === null || isAtlas === undefined) {
            isAtlas = true;
        }
        if (isAtlas) {
            try {
                this.scene = await PIXI.Assets.load(
                    _jsonPath,
                    _updateProgressFnctn
                );
            } catch (err) {
                console.error("Error loading spritesheet:", err);
            }
        } else {
            const imagesObj = this.createImagesObject(assetBasePath, placemenisObj);
            const loadResult = await PIXI.Assets.load(imagesObj, _updateProgressFnctn);
            // Build a texName→texture map so createFrame() can look up textures by
            // short name while the global PIXI cache stores them under full-path aliases.
            const sceneTextures: Record<string, PIXI.Texture> = {};
            for (const imgInfo of imagesObj) {
                const tex = loadResult[imgInfo.alias];
                if (tex) sceneTextures[imgInfo._texName] = tex;
            }
            this.scene = loadResult;
            (this.scene as any).textures = sceneTextures;
            // Keep track of registered full-path aliases for proper cleanup on destroy.
            this._imageAliases = imagesObj.map(img => img.alias);
        }

        this.sceneName = _jsonPath;
        if (placemenisObj.fonts.length === 0) {
            this.initScene(placemenisObj);
            _loadCompleteFnctn();
            return;
        }

        for (let i = 0; i < placemenisObj.fonts.length; i++) {
            const fontName: string = placemenisObj.fonts[i];
            const fntUrl: string =
                assetBasePath + "bitmapFonts/" + fontName + ".fnt";
            const pngUrl: string =
                assetBasePath + "bitmapFonts/" + fontName + ".png";

            let xmlString: string;
            try {
                const response = await fetch(fntUrl);
                if (!response.ok)
                    throw new Error(
                        `Failed to fetch font XML: ${response.statusText}`
                    );
                xmlString = await response.text();
            } catch (err) {
                console.error("Error fetching font XML:", err);
                continue;
            }

            let texture: PIXI.Texture;
            try {
                texture = await PIXI.Assets.load(pngUrl);
            } catch (err) {
                console.error("Error loading font texture:", err);
                continue;
            }

            // PIXI v8: BitmapFont.available was removed; fall back via cache check via any
            if (!(PIXI.BitmapFont as any).available?.[fontName]) {
                try {
                    // PIXI v8: install takes an options object
                    (PIXI.BitmapFont as any).install({
                        data: xmlString,
                        textures: texture,
                    });
                } catch (err) {
                    console.error("Error installing bitmap font:", err);
                }
            }

            if (i === placemenisObj.fonts.length - 1) {
                this.initScene(placemenisObj);
                _loadCompleteFnctn();
            }
        }
    }

    createFrame(itemName: string): PIXI.Sprite | null {
        return new PIXI.Sprite(this.scene!.textures[itemName]);
    }

    private createImagesObject(
        assetBasePath: string,
        obj: SceneData
    ): { alias: string; src: string; _texName: string }[] {
        const images: { alias: string; src: string; _texName: string }[] = [];
        const record: any = {};
        const templates: Record<string, TemplateData> = obj.templates;
        for (const template in templates) {
            const children = templates[template].children;
            for (const child in children) {
                const childObj: BaseAssetData = children[child];
                if (childObj.type === "img" || childObj.type === "9slice") {
                    const imgData: SpriteData = <SpriteData>childObj;
                    if (!record[imgData.name]) {
                        record[imgData.name] = true;
                        let texName: string = imgData.name.endsWith("_9S")
                            ? imgData.name.slice(0, -3)
                            : imgData.name;
                        texName = texName.endsWith("_IMG")
                            ? texName.slice(0, -4)
                            : texName;
                        // Use the full path as alias to ensure uniqueness across scenes.
                        // Scenes from different pages may share the same file name but
                        // live in different directories — a short alias would collide in
                        // PIXI's global Assets cache; the full path is guaranteed unique.
                        const fullAlias = assetBasePath + imgData.filePath;
                        images.push({
                            alias: fullAlias,
                            src: fullAlias + `?t=${Date.now()}`,
                            _texName: texName,
                        });
                    }
                }

                if (childObj.type === "animatedSprite") {
                    const animData = childObj as AnimatedSpriteData;
                    for (const framePath of animData.framePaths) {
                        if (!record[framePath]) {
                            record[framePath] = true;
                            const fullAlias = assetBasePath + framePath;
                            images.push({
                                alias: fullAlias,
                                src: fullAlias + `?t=${Date.now()}`,
                                _texName: framePath,
                            });
                        }
                    }
                }
            }
        }
        return images;
    }

    getNumOfFrames(_framePrefix: string): number {
        let num = 0;
        const a: any = this.scene!.data;
        for (const k in a) {
            if (k.indexOf(_framePrefix) !== -1) {
                num++;
            }
        }
        return num;
    }

    createMovieClip(_framePrefix: string): PIXI.AnimatedSprite {
        const frames: PIXI.Texture[] = [];
        const numFrames = this.getNumOfFrames(_framePrefix);
        for (let i = 0; i < numFrames; i++) {
            const val = i < 10 ? "0" + i : i;
            const textureName = _framePrefix + "00" + val;
            frames.push(PIXI.Texture.from(textureName));
        }
        const mc = new PIXI.AnimatedSprite(frames);
        mc.animationSpeed = 1;
        mc.loop = false;
        mc.name = _framePrefix;
        return mc;
    }

    initScene(_placementsObj: SceneData): void {
        this.data = _placementsObj;
    }

    getChildrenFrames(_templateName: string): Record<string, AnimTrackData[]> {
        const frames: Record<string, AnimTrackData[]> = {};
        const templates = this.data.templates;
        const animTracks = this.data.animTracks!;
        const baseNode = templates[_templateName];
        if (baseNode && baseNode.children) {
            for (let i = 0; i < baseNode.children.length; i++) {
                const childNode = baseNode.children[i] as InstanceData;
                const childInstanceName = childNode.instanceName;
                const combinedName = childInstanceName + "_" + _templateName;
                if (animTracks[combinedName]) {
                    frames[childInstanceName] = animTracks[combinedName];
                } else {
                    // Fallback: the template name may contain underscores, causing the
                    // exporter (which splits on the last '_') to store the key with only
                    // part of the template name as the suffix. Re-derive the correct key
                    // by matching against all known template names.
                    for (const knownTemplate of Object.keys(templates)) {
                        const suffix = "_" + knownTemplate;
                        const candidateKey = childInstanceName + suffix;
                        if (animTracks[candidateKey]) {
                            frames[childInstanceName] = animTracks[candidateKey];
                            break;
                        }
                    }
                }
            }
        }
        return frames;
    }

    static getAssetType(value: string): any {
        if (this.assetTypes.has(value as AssetType)) {
            return this.assetTypes.get(value as AssetType);
        }
        return null;
    }

    static isAssetType(value: string): value is AssetType {
        return this.assetTypes.has(value as AssetType);
    }

    spawn(tempName: string): ZContainer | undefined {
        const templates = this.data.templates;
        const baseNode = templates[tempName];
        if (!baseNode) {
            return;
        }
        let mc: ZContainer;
        const frames = this.getChildrenFrames(tempName);

        if (Object.keys(frames).length > 0) {
            mc = new ZTimeline();
            this.createAsset(mc, baseNode);
            (mc as ZTimeline).setFrames(frames);
            if (this.data.cuePoints && this.data.cuePoints[tempName]) {
                (mc as ZTimeline).setCuePoints(this.data.cuePoints[tempName]);
            }
            (mc as ZTimeline).gotoAndStop(0);
        } else {
            mc = new (ZScene.getAssetType(baseNode.type) || ZContainer)();
            this.createAsset(mc, baseNode);
            mc.init();
        }

        return mc;
    }

    getAllAssets(o: any, allAssets: any): any {
        for (const k in o) {
            if (k === "type" && o[k] === "asset") {
                allAssets[o["name"]] = o;
            }
            if (o[k] instanceof Object) {
                this.getAllAssets(o[k], allAssets);
            }
        }
        return allAssets;
    }

    degreesToRadians(degrees: number): number {
        return (degrees * Math.PI) / 180;
    }

    async createAsset(mc: ZContainer, baseNode: TemplateData): Promise<void> {
        for (let i = 0; i < baseNode.children.length; i++) {
            const childNode = baseNode.children[i] as BaseAssetData;
            const _name = childNode.name;
            const type = childNode.type;
            let asset: any;

            if (type === "inputField") {
                const inputData = childNode as TextInputData;
                asset = new ZTextInput(inputData);
                asset.name = _name;
                (mc as any)[_name] = asset;
                mc.addChild(asset);
                this.applyFilters(childNode, asset);
            }

            if (type === "bitmapFontLocked") {
                const textInstanceNode = childNode as BitmapFontLocked;
                if (
                    textInstanceNode.fontName &&
                    (PIXI.BitmapFont as any).available?.[textInstanceNode.fontName as string]
                ) {
                    // PIXI v8: BitmapText constructor takes an options object
                    const tf = new PIXI.BitmapText({
                        text: textInstanceNode.text || "",
                        style: {
                            fontFamily:
                                textInstanceNode.fontName as string,
                            align:
                                (textInstanceNode.align as any) || "left",
                        },
                    });

                    if (
                        textInstanceNode.textAnchorX !== undefined &&
                        textInstanceNode.textAnchorY !== undefined
                    ) {
                        tf.anchor.set(
                            textInstanceNode.textAnchorX,
                            textInstanceNode.textAnchorY
                        );
                    }
                    if (
                        textInstanceNode.pivotX !== undefined &&
                        textInstanceNode.pivotY !== undefined
                    ) {
                        tf.pivot.set(
                            textInstanceNode.pivotX,
                            textInstanceNode.pivotY
                        );
                    }
                    tf.name = _name;
                    if (_name !== "label") (mc as any)[_name] = tf; // Container.label backs .name in Pixi 8
                    mc.addChild(tf);
                    if (textInstanceNode.x !== undefined) tf.x = textInstanceNode.x;
                    if (textInstanceNode.y !== undefined) tf.y = textInstanceNode.y;
                    this.applyFilters(childNode, tf);
                }
            }

            if (type === "bitmapText" || type === "textField") {
                const textInstanceNode = childNode as any as TextData;
                if (
                    textInstanceNode.uniqueFontName &&
                    (PIXI.BitmapFont as any).available?.[
                    textInstanceNode.uniqueFontName as string
                    ]
                ) {
                    // PIXI v8: BitmapText constructor takes an options object
                    const tf = new PIXI.BitmapText({
                        text: textInstanceNode.text || "",
                        style: {
                            fontFamily:
                                textInstanceNode.uniqueFontName as string,
                            fontSize: textInstanceNode.size as number,
                            letterSpacing: textInstanceNode.letterSpacing || 0,
                            align:
                                (textInstanceNode.align as any) || "left",
                        },
                    });

                    if (
                        textInstanceNode.textAnchorX !== undefined &&
                        textInstanceNode.textAnchorY !== undefined
                    ) {
                        tf.anchor.set(
                            textInstanceNode.textAnchorX,
                            textInstanceNode.textAnchorY
                        );
                    }
                    if (
                        textInstanceNode.pivotX !== undefined &&
                        textInstanceNode.pivotY !== undefined
                    ) {
                        tf.pivot.set(
                            textInstanceNode.pivotX,
                            textInstanceNode.pivotY
                        );
                    }
                    tf.name = _name;
                    if (_name !== "label") (mc as any)[_name] = tf; // Container.label backs .name in Pixi 8
                    mc.addChild(tf);
                    tf.x = textInstanceNode.x;
                    tf.y = textInstanceNode.y;
                    this.applyFilters(childNode, tf);
                } else {
                    // PIXI v8 TextStyle is constructed differently
                    const style: any = {
                        fontFamily: textInstanceNode.fontName,
                        fontSize: textInstanceNode.size,
                        align: "center",
                    };

                    if (textInstanceNode.size) {
                        style.fontSize = textInstanceNode.size;
                    }

                    if (
                        textInstanceNode.color ||
                        textInstanceNode.fillType === "solid"
                    ) {
                        style.fill = textInstanceNode.color;
                    }

                    if (
                        textInstanceNode.fillType === "gradient" &&
                        textInstanceNode.gradientData
                    ) {
                        // PIXI v8: use FillGradient for gradient fills
                        const gradient = new FillGradient(
                            0,
                            0,
                            0,
                            Number(textInstanceNode.size) || 16
                        );
                        gradient.addColorStop(
                            textInstanceNode.gradientData.percentages[0],
                            textInstanceNode.gradientData.colors[0]
                        );
                        gradient.addColorStop(
                            textInstanceNode.gradientData.percentages[1],
                            textInstanceNode.gradientData.colors[1]
                        );
                        style.fill = gradient;
                    }

                    if (textInstanceNode.align) {
                        style.align = textInstanceNode.align;
                    }

                    // PIXI v8: stroke is an object { color, width }
                    if (
                        textInstanceNode.stroke ||
                        textInstanceNode.strokeThickness
                    ) {
                        style.stroke = {
                            color: textInstanceNode.stroke || "#000000",
                            width: textInstanceNode.strokeThickness || 1,
                        };
                    }

                    if (textInstanceNode.wordWrap) {
                        style.wordWrap = textInstanceNode.wordWrap;
                    }
                    if (textInstanceNode.wordWrapWidth) {
                        style.wordWrapWidth = textInstanceNode.wordWrapWidth;
                    }
                    if (textInstanceNode.breakWords) {
                        style.breakWords = textInstanceNode.breakWords;
                    }
                    if (textInstanceNode.leading) {
                        style.leading = textInstanceNode.leading;
                    }
                    if (textInstanceNode.letterSpacing) {
                        style.letterSpacing = textInstanceNode.letterSpacing;
                    }
                    if (textInstanceNode.padding) {
                        style.padding = textInstanceNode.padding as number;
                    }
                    if (textInstanceNode.fontWeight) {
                        style.fontWeight = textInstanceNode.fontWeight;
                    }

                    // PIXI v8: dropShadow is an object { alpha, angle, blur, color, distance }
                    if (textInstanceNode.dropShadow) {
                        style.dropShadow = {
                            alpha: 1,
                            angle: textInstanceNode.dropShadowAngle || 0,
                            blur: textInstanceNode.dropShadowBlur || 0,
                            color: textInstanceNode.dropShadowColor || "#000000",
                            distance:
                                textInstanceNode.dropShadowDistance || 0,
                        };
                    }

                    // PIXI v8: Text constructor takes an options object
                    const tf = new PIXI.Text({
                        text: textInstanceNode.text + "",
                        style,
                    });

                    if (
                        textInstanceNode.textAnchorX !== undefined &&
                        textInstanceNode.textAnchorY !== undefined
                    ) {
                        tf.anchor.set(
                            textInstanceNode.textAnchorX,
                            textInstanceNode.textAnchorY
                        );
                    }
                    if (
                        textInstanceNode.pivotX !== undefined &&
                        textInstanceNode.pivotY !== undefined
                    ) {
                        tf.pivot.set(
                            textInstanceNode.pivotX,
                            textInstanceNode.pivotY
                        );
                    }

                    tf.name = _name;
                    tf.x = textInstanceNode.x;
                    tf.y = textInstanceNode.y;
                    if (_name !== "label") (mc as any)[_name] = tf; // Container.label backs .name in Pixi 8
                    mc.addChild(tf);
                    this.applyFilters(childNode, tf);
                }
            }

            if (type === "img") {
                const spriteData = childNode as SpriteData;
                const _w: number = spriteData.width;
                const _h: number = spriteData.height;
                const _x: number = spriteData.x || 0;
                const _y: number = spriteData.y || 0;
                const pivotX: number = spriteData.pivotX || 0;
                const pivotY: number = spriteData.pivotY || 0;
                let texName = _name;
                texName = texName.endsWith("_IMG")
                    ? texName.slice(0, -4)
                    : texName;
                const img = this.createFrame(texName);
                if (!img) {
                    return;
                }
                img.name = _name;
                (mc as any)[texName] = img;
                mc.addChild(img);
                img.x = _x;
                img.y = _y;
                img.width = _w;
                img.height = _h;
                img.pivot.set(pivotX, pivotY);
            }

            if (type === "9slice") {
                const nineSliceData = childNode as NineSliceData;
                const _w: number = nineSliceData.width;
                const _h: number = nineSliceData.height;
                const _x: number = nineSliceData.x || 0;
                const _y: number = nineSliceData.y || 0;
                const pivotX: number = nineSliceData.pivotX || 0;
                const pivotY: number = nineSliceData.pivotY || 0;
                let texName = _name;
                texName = texName.endsWith("_9S")
                    ? texName.slice(0, -3)
                    : texName;
                const nineSlice: ZNineSlice = new ZNineSlice(
                    this.scene!.textures[texName],
                    nineSliceData,
                    this.orientation
                );
                nineSlice.name = _name;
                (mc as any)[texName] = nineSlice;
                mc.addChild(nineSlice);
                this.addToResizeMap(nineSlice);
                nineSlice.x = _x;
                nineSlice.y = _y;
                nineSlice.pivot.set(pivotX, pivotY);
            }

            if (ZScene.isAssetType(type)) {
                const instanceData = childNode as InstanceData;
                if (instanceData.guide) continue;
                const frames = this.getChildrenFrames(childNode.name);

                if (Object.keys(frames).length > 0) {
                    asset = new ZTimeline();
                    asset.setFrames(frames);
                    if (
                        this.data.cuePoints &&
                        this.data.cuePoints[childNode.name]
                    ) {
                        (asset as ZTimeline).setCuePoints(
                            this.data.cuePoints[childNode.name]
                        );
                    }
                } else {
                    asset = new (ZScene.getAssetType(type) || ZContainer)();
                }

                asset.name = instanceData.instanceName;
                if (!asset.name) {
                    return;
                }
                (mc as any)[asset.name] = asset;
                this.applyFilters(childNode, asset);
                asset.setInstanceData(instanceData, this.orientation);
                mc.addChild(asset);
                this.addToResizeMap(asset);
            }

            if (type === "particle") {
                let particleBasePath = this.assetBasePath;
                if (!particleBasePath.endsWith("/")) {
                    particleBasePath += "/";
                }
                const particleData = childNode as ParticleData;
                const jsonPath =
                    particleBasePath +
                    particleData.jsonPath +
                    `?t=${Date.now()}`;
                const pngPaths =
                    particleBasePath +
                    particleData.pngPaths +
                    `?t=${Date.now()}`;
                PIXI.Assets.load(pngPaths)
                    .then((texture: PIXI.Texture) => {
                        PIXI.Assets.load(jsonPath)
                            .then((pData: any) => {
                                mc.loadParticle(pData, texture, pData.name);
                            })
                            .catch((err) => {
                                console.error(
                                    "Failed to load particle data:",
                                    err
                                );
                            });
                    });
            }

            if (type === "spine") {
                let spineBasePath = this.assetBasePath;
                if (!spineBasePath.endsWith("/")) {
                    spineBasePath += "/";
                }
                const spineData = childNode as SpineData;
                const zSpine = new ZSpine(spineData, spineBasePath);
                await zSpine.load((spine: Spine | undefined) => {
                    if (spine) {
                        mc.setChilSpineData(spineData);
                        mc.addChild(spine);
                        if (
                            spineData.slotAttachments &&
                            spineData.slotAttachments.length > 0
                        ) {
                            for (const attachment of spineData.slotAttachments) {
                                const slotIndex =
                                    // spine-pixi-v8: use findSlot+indexOf (no findSlotIndex)
                                    (() => {
                                        const s = spine.skeleton.findSlot(attachment.slotName);
                                        return s ? spine.skeleton.slots.indexOf(s) : -1;
                                    })();
                                if (slotIndex < 0) continue;
                                const slotContainer = (spine as any)
                                    .slotContainers?.[slotIndex];
                                if (!slotContainer) continue;
                                this.addSlotAttachment(
                                    attachment.assetData,
                                    slotContainer
                                );
                            }
                        }
                    }
                });
            }

            if (type === "animatedSprite") {
                const animData = childNode as AnimatedSpriteData;
                const textures: PIXI.Texture[] = animData.framePaths.map(fp => {
                    return this.scene?.textures[fp] ?? PIXI.Texture.from(this.assetBasePath + fp);
                });
                const sprite = new PIXI.AnimatedSprite(textures);
                sprite.animationSpeed = animData.fps / 60;
                sprite.x = animData.x || 0;
                sprite.y = animData.y || 0;
                sprite.loop = false;
                sprite.name = _name;
                (mc as any)[_name] = sprite;
                mc.addChild(sprite);
                this.applyFilters(childNode, sprite);
            }

            const templates = this.data.templates;
            const childTempObj = templates[childNode.name];
            if (childTempObj && childTempObj.children) {
                if (asset) {
                    this.createAsset(asset, childTempObj);
                } else {
                    this.createAsset(mc, childTempObj);
                }
            }
            asset?.init();
        }
    }

    private addSlotAttachment(
        assetData: BaseAssetData,
        slotContainer: PIXI.Container
    ): void {
        if (ZScene.isAssetType(assetData.type)) {
            const instanceData = assetData as InstanceData;
            const child = this.spawn(instanceData.name);
            if (child) {
                child.name = instanceData.instanceName;
                child.setInstanceData(instanceData, this.orientation);
                slotContainer.addChild(child);
            }
        }
    }

    applyFilters(obj: any, tf: PIXI.Container): void {
        if (obj.filters) {
            for (const k in obj.filters) {
                const filter = obj.filters[k];
                if (filter.type === "dropShadow") {
                    const dropShadowFilter = new DropShadowFilter();
                    dropShadowFilter.alpha = filter.alpha;
                    dropShadowFilter.blur = filter.blur;
                    dropShadowFilter.color = filter.color;
                    // pixi-filters v6: distance+rotation replaced by offset
                    const _angle: number = filter.rotation || 0;
                    const _dist: number = filter.distance || 4;
                    dropShadowFilter.offset = {
                        x: Math.cos(_angle) * _dist,
                        y: Math.sin(_angle) * _dist,
                    };
                    if (!tf.filters) {
                        tf.filters = [];
                    }
                    (tf.filters as any[]).push(dropShadowFilter);
                }
                if (filter.type === "blur") {
                    const blurFilter = new PIXI.BlurFilter();
                    blurFilter.blur = filter.blur;
                    if (!tf.filters) {
                        tf.filters = [];
                    }
                    (tf.filters as any[]).push(blurFilter);
                }
                if (filter.type === "colorMatrix") {
                    const colorMatrixFilter = new PIXI.ColorMatrixFilter();
                    if (filter.matrix) {
                        colorMatrixFilter.matrix = filter.matrix;
                    }
                    if (!tf.filters) {
                        tf.filters = [];
                    }
                    (tf.filters as any[]).push(colorMatrixFilter);
                }
            }
        }
    }

    async createBitmapTextFromXML(
        xmlUrl: string,
        textToDisplay: string,
        fontName: string,
        fontSize: number,
        callback: Function
    ): Promise<null> {
        const response = await fetch(xmlUrl);
        if (!response.ok) {
            throw new Error(
                `Failed to fetch XML font data: ${response.statusText}`
            );
        }
        const xmlData = await response.text();
        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(xmlData, "text/xml");
        const pageElement = xmlDoc.querySelector("page");
        if (!pageElement) {
            throw new Error("Page element not found in XML");
        }
        const fileAttribute = pageElement.getAttribute("file");
        if (!fileAttribute) {
            throw new Error("Page file attribute not found in XML");
        }
        const textureUrl: string = "./../assets/" + fileAttribute;

        this.loadTexture(textureUrl)
            .then((texture) => {
                // PIXI v8: BitmapFont.install takes an options object
                (PIXI.BitmapFont as any).install({
                    data: xmlDoc,
                    textures: texture,
                });
                if ((PIXI.BitmapFont as any).available?.[fontName]) {
                    callback();
                }
            })
            .catch((error) => {
                console.error("Error loading texture:", error);
            });

        return null;
    }

    /** Loads a texture from a given URL using the PIXI v8 asset loader. */
    loadTexture(textureUrl: string): Promise<PIXI.Texture> {
        return PIXI.Assets.load<PIXI.Texture>(textureUrl);
    }
}
