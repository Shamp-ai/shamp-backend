"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DicebearService = void 0;
const axios_1 = __importDefault(require("axios"));
// Allowed values for avataaars (partial, add more as needed)
const allowedAvataaarsOptions = {
    accessories: ['Blank', 'Kurt', 'Prescription01', 'Prescription02', 'Round', 'Sunglasses', 'Wayfarers'],
    clothing: ['BlazerShirt', 'BlazerSweater', 'CollarSweater', 'GraphicShirt', 'Hoodie', 'Overall', 'ShirtCrewNeck', 'ShirtScoopNeck', 'ShirtVNeck'],
    eyebrows: ['Default', 'Angry', 'AngryNatural', 'DefaultNatural', 'FlatNatural', 'RaisedExcited', 'RaisedExcitedNatural', 'SadConcerned', 'SadConcernedNatural', 'UnibrowNatural', 'UpDown', 'UpDownNatural'],
    eyes: ['Default', 'Close', 'Cry', 'Dizzy', 'EyeRoll', 'Happy', 'Hearts', 'Side', 'Squint', 'Surprised', 'Wink', 'WinkWacky'],
    facialHair: ['Blank', 'BeardMedium', 'BeardLight', 'BeardMajestic', 'MoustacheFancy', 'MoustacheMagnum'],
    facialHairColor: ['Auburn', 'Black', 'Blonde', 'BlondeGolden', 'Brown', 'BrownDark', 'Platinum', 'Red'],
    hairColor: ['Auburn', 'Black', 'Blonde', 'BlondeGolden', 'Brown', 'BrownDark', 'PastelPink', 'Platinum', 'Red', 'SilverGray'],
    mouth: ['Concerned', 'Default', 'Disbelief', 'Eating', 'Grimace', 'Sad', 'ScreamOpen', 'Serious', 'Smile', 'Tongue', 'Twinkle', 'Vomit'],
    skinColor: ['Tanned', 'Yellow', 'Pale', 'Light', 'Brown', 'DarkBrown', 'Black'],
    top: ['NoHair', 'Eyepatch', 'Hat', 'Hijab', 'Turban', 'WinterHat1', 'WinterHat2', 'WinterHat3', 'WinterHat4', 'LongHairBigHair', 'LongHairBob', 'LongHairBun', 'LongHairCurly', 'LongHairCurvy', 'LongHairDreads', 'LongHairFrida', 'LongHairFro', 'LongHairFroBand', 'LongHairNotTooLong', 'LongHairShavedSides', 'LongHairMiaWallace', 'LongHairStraight', 'LongHairStraight2', 'LongHairStraightStrand', 'ShortHairDreads01', 'ShortHairDreads02', 'ShortHairFrizzle', 'ShortHairShaggyMullet', 'ShortHairShortCurly', 'ShortHairShortFlat', 'ShortHairShortRound', 'ShortHairShortWaved', 'ShortHairSides', 'ShortHairTheCaesar', 'ShortHairTheCaesarSidePart'],
};
// Allowed values for avataaars-neutral (partial, add more as needed)
const allowedAvataaarsNeutralOptions = {
    eyebrows: ['Default', 'Angry', 'Sad', 'Raised', 'Unibrow'],
    eyes: ['Default', 'Happy', 'Squint', 'Surprised', 'Wink'],
    mouth: ['Default', 'Smile', 'Frown', 'Open', 'Serious'],
    nose: ['Default', 'Round', 'Pointed', 'Wide'],
    backgroundColor: ['Blue', 'Green', 'Red', 'Yellow', 'Purple', 'Orange', 'Pink', 'Gray'],
};
function isValidOption(style, option, value) {
    if (style === 'avataaars' && allowedAvataaarsOptions[option]) {
        return allowedAvataaarsOptions[option].includes(value);
    }
    if (style === 'avataaars-neutral' && allowedAvataaarsNeutralOptions[option]) {
        return allowedAvataaarsNeutralOptions[option].includes(value);
    }
    return true; // If not in the list, allow (for numeric or probability fields)
}
function postProcessAvatarOptions(options, persona) {
    const gender = (persona.gender || '').toLowerCase().replace(/[^a-z]/g, '');
    const traits = (typeof persona.traits === 'string') ? persona.traits.toLowerCase() : JSON.stringify(persona.traits || '').toLowerCase();
    const background = (persona.background || '').toLowerCase();
    const name = (persona.name || '').toLowerCase();
    // Gender-based rules
    if (gender === 'male') {
        // Remove hijab, long hair, etc.
        if (options.top && [
            'Hijab', 'LongHairBigHair', 'LongHairBob', 'LongHairBun', 'LongHairCurly', 'LongHairCurvy', 'LongHairDreads', 'LongHairFrida', 'LongHairFro', 'LongHairFroBand', 'LongHairNotTooLong', 'LongHairShavedSides', 'LongHairMiaWallace', 'LongHairStraight', 'LongHairStraight2', 'LongHairStraightStrand'
        ].includes(options.top)) {
            options.top = 'ShortHairShortFlat';
        }
        // Prefer facial hair if trait or background suggests (e.g., "beard", "mature")
        if ((traits.includes('beard') || background.includes('mature')) && (!options.facialHair || options.facialHair === 'Blank')) {
            options.facialHair = 'BeardLight';
        }
    }
    if (gender === 'female') {
        // Remove facial hair
        if (options.facialHair && options.facialHair !== 'Blank') {
            options.facialHair = 'Blank';
        }
        // Prefer feminine hair
        if (options.top && [
            'ShortHairShortFlat', 'ShortHairDreads01', 'ShortHairDreads02', 'ShortHairFrizzle', 'ShortHairShaggyMullet', 'ShortHairShortCurly', 'ShortHairShortRound', 'ShortHairShortWaved', 'ShortHairSides', 'ShortHairTheCaesar', 'ShortHairTheCaesarSidePart'
        ].includes(options.top)) {
            options.top = 'LongHairStraight';
        }
        // If Muslim or background/traits suggest, use Hijab
        if ((background.includes('muslim') || traits.includes('hijab')) && options.top !== 'Hijab') {
            options.top = 'Hijab';
        }
    }
    if (gender === 'prefernottosay' || gender === 'prefernotsay' || gender === 'nonbinary' || gender === 'other') {
        // Use only neutral options or mix features
        if (options.facialHair && options.facialHair !== 'Blank') {
            options.facialHair = 'Blank';
        }
        options.top = 'NoHair';
    }
    // Cultural/trait-based rules
    // If background or traits suggest "muslim" and female, use Hijab
    if ((background.includes('muslim') || traits.includes('hijab')) && gender === 'female') {
        options.top = 'Hijab';
    }
    // If background or traits suggest "afro" or "african", prefer LongHairFro or similar
    if ((background.includes('afro') || background.includes('african') || traits.includes('afro')) && (!options.top || !options.top.toLowerCase().includes('fro'))) {
        options.top = 'LongHairFro';
    }
    // If background or traits suggest "asian", prefer straight hair
    if ((background.includes('asian') || traits.includes('asian')) && (!options.top || !options.top.toLowerCase().includes('straight'))) {
        options.top = 'LongHairStraight';
    }
    // If background or traits suggest "latino" or "latina", prefer dark hair
    if ((background.includes('latino') || background.includes('latina') || traits.includes('latino')) && (!options.hairColor || options.hairColor !== 'Black')) {
        options.hairColor = 'Black';
    }
    // If traits or background suggest "glasses", set accessories
    if ((traits.includes('glasses') || background.includes('glasses')) && (!options.accessories || options.accessories === 'Blank')) {
        options.accessories = 'Prescription01';
    }
    // If traits or background suggest "smile", set mouth
    if ((traits.includes('smile') || background.includes('smile')) && (!options.mouth || options.mouth !== 'Smile')) {
        options.mouth = 'Smile';
    }
    // If name is common for a specific culture, you can add more rules here
    return options;
}
function deterministicAvatarOptions(persona, style) {
    // Start with gendered defaults
    let options = {};
    const gender = (persona.gender || '').toLowerCase().replace(/[^a-z]/g, '');
    if (style === 'avataaars') {
        if (gender === 'male') {
            options = {
                accessories: 'Blank',
                clothing: 'ShirtCrewNeck',
                top: 'ShortHairShortFlat', // masculine
                facialHair: 'BeardLight', // default some facial hair
                eyebrows: 'Default',
                eyes: 'Default',
                mouth: 'Default',
                skinColor: 'Light',
                hairColor: 'Brown',
                facialHairColor: 'Brown',
            };
        }
        else if (gender === 'female') {
            options = {
                accessories: 'Blank',
                clothing: 'ShirtCrewNeck',
                top: 'LongHairStraight', // feminine
                facialHair: 'Blank',
                eyebrows: 'Default',
                eyes: 'Default',
                mouth: 'Default',
                skinColor: 'Light',
                hairColor: 'Brown',
                facialHairColor: 'Brown',
            };
        }
        else {
            // nonbinary/other
            options = {
                accessories: 'Blank',
                clothing: 'ShirtCrewNeck',
                top: 'NoHair',
                facialHair: 'Blank',
                eyebrows: 'Default',
                eyes: 'Default',
                mouth: 'Default',
                skinColor: 'Light',
                hairColor: 'Brown',
                facialHairColor: 'Brown',
            };
        }
    }
    else {
        options = {
            eyebrows: 'Default',
            eyes: 'Default',
            mouth: 'Default',
            nose: 'Default',
            backgroundColor: 'Blue',
        };
    }
    // Apply deterministic rules based on persona fields
    options = postProcessAvatarOptions(options, persona);
    return options;
}
class DicebearService {
    static async generateAvatarSvg(persona) {
        // Choose style based on gender
        let style = 'avataaars';
        const gender = (persona.gender || '').toLowerCase().replace(/[^a-z]/g, '');
        if (['prefernottosay', 'prefernotsay', 'nonbinary', 'other'].includes(gender)) {
            style = 'avataaars-neutral';
        }
        // 1. Deterministically generate avatar options
        const options = deterministicAvatarOptions(persona, style);
        // 2. Build DiceBear API URL with validated options
        const baseUrl = `https://api.dicebear.com/8.x/${style}/svg?seed=${encodeURIComponent(persona.name)}`;
        const params = Object.entries(options)
            .filter(([k, v]) => v !== null && v !== undefined && isValidOption(style, k, v))
            .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
            .join('&');
        let url = params ? `${baseUrl}&${params}` : baseUrl;
        // 3. Fetch SVG from DiceBear, fallback to just the seed if 400 error
        try {
            const response = await axios_1.default.get(url);
            return response.data;
        }
        catch (err) {
            if (err.response && err.response.status === 400) {
                // Retry with just the seed
                const fallbackResponse = await axios_1.default.get(baseUrl);
                return fallbackResponse.data;
            }
            throw err;
        }
    }
}
exports.DicebearService = DicebearService;
