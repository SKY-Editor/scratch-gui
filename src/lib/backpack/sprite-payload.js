import createThumbnail from './thumbnail';

/**
 * 3D 角色没有 2D 造型可截，退化成一张中性色的“3D”占位图。
 * 只在 target.thumbnail 还没拍出来时用（例如新建后立刻拖进背包）。
 * @returns {string} PNG data URL
 */
const make3dThumbnail = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#1c1c1c';
    ctx.fillRect(0, 0, 96, 96);
    ctx.strokeStyle = '#8a8a8a';
    ctx.lineWidth = 2;
    ctx.strokeRect(18, 26, 40, 40);
    ctx.beginPath();
    ctx.moveTo(18, 26);
    ctx.lineTo(34, 14);
    ctx.lineTo(74, 14);
    ctx.lineTo(58, 26);
    ctx.moveTo(58, 26);
    ctx.lineTo(74, 14);
    ctx.lineTo(74, 54);
    ctx.lineTo(58, 66);
    ctx.stroke();
    ctx.fillStyle = '#cfcfcf';
    ctx.font = '600 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('3D', 48, 82);
    return canvas.toDataURL('image/png');
};

const spritePayload = (id, vm) => {
    const target = vm.runtime.getTargetById(id);
    if (!target) return null;

    return vm.exportSprite(
        id,
        'base64'
    ).then(zippedSprite => {
        const payload = {
            type: 'sprite',
            name: target.sprite.name,
            mime: 'application/zip',
            body: zippedSprite,
            // Filled in below
            thumbnail: ''
        };

        const costume = target.sprite.costumes && target.sprite.costumes[target.currentCostume];
        const costumeDataUrl = costume && costume.asset ?
            costume.asset.encodeDataURI() :
            (target.thumbnail || make3dThumbnail());

        return createThumbnail(costumeDataUrl).then(thumbnail => {
            payload.thumbnail = thumbnail;
            return payload;
        });
    });
};

export default spritePayload;
