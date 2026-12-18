import { hashPassword } from '../common/password';
import { DateTime } from 'luxon';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { BUSINESS_TIMEZONE, timeToMinutes, toMinor } from '@serein/shared';
import { createDatabase } from './client';
import { loadEnv } from './load-env';
import * as schema from './schema';

loadEnv();

const TZ = BUSINESS_TIMEZONE;
const uid = (namespace: number, index: number): string =>
  `${namespace.toString(16).padStart(8, '0')}-0000-4000-8000-${(namespace * 100000 + index).toString(16).padStart(12, '0')}`;
const dec = (minor: number): string => (minor / 100).toFixed(2);
const money = (value: string): number => toMinor(value);

const BUSINESS_ID = uid(1, 1);
const BRANCH_ID = uid(2, 1);

const PRODUCT_CATEGORIES = [
  { key: 'Skincare', name: 'Skincare', description: 'Daily rituals for a calm, resilient barrier.', image: '/images/products/cream.jpg' },
  { key: 'Body Care', name: 'Body Care', description: 'Slow, sensorial formulas for skin after bathing.', image: '/images/products/body-lotion.jpg' },
  { key: 'Hair Care', name: 'Hair Care', description: 'Scalp-first care with lightweight botanicals.', image: '/images/products/hair-oil.jpg' },
  { key: 'Fragrance', name: 'Fragrance', description: 'Quiet, resinous scents for home and skin.', image: '/images/products/perfume.jpg' },
  { key: 'Wellness', name: 'Wellness', description: 'Small tools and blends for restful evenings.', image: '/images/products/tea.jpg' },
];

const SERVICE_CATEGORIES = [
  { key: 'Facials', name: 'Facials', description: 'Considered facial treatments tailored to your skin on the day.' },
  { key: 'Advanced Skin', name: 'Advanced Skin', description: 'Targeted protocols for texture, tone and renewal.' },
  { key: 'Massage', name: 'Massage', description: 'Therapeutic and aromatic massage in private suites.' },
  { key: 'Body Rituals', name: 'Body Rituals', description: 'Polishes, wraps and warming body ceremonies.' },
  { key: 'Wellness Journeys', name: 'Wellness Journeys', description: 'Longer escapes that combine treatment, rest and tea.' },
];

const PRODUCTS: Array<{
  category: string;
  name: string;
  image: string;
  featured?: boolean;
  short: string;
  description: string;
  ingredients: string;
  howToUse: string;
  variants: Array<{ name: string; price: string; cost: string; stock: number; low: number }>;
}> = [
  { category: 'Skincare', name: 'Renewal Serum', image: '/images/products/serum.jpg', featured: true, short: 'A nightly niacinamide and peptide serum for smoother, stronger-looking skin.', description: 'Renewal Serum pairs 5% niacinamide with a triple-peptide complex and squalane to support the skin barrier overnight. The finish is weightless, never sticky, and layers cleanly beneath moisturiser.', ingredients: 'Aqua, Niacinamide, Glycerin, Squalane, Panthenol, Acetyl Hexapeptide-8, Sodium Hyaluronate, Allantoin.', howToUse: 'Press three to four drops onto clean, dry skin at night. Follow with Velvet Barrier Cream. Use sunscreen the next morning.', variants: [{ name: '30 ml', price: '2490.00', cost: '980.00', stock: 38, low: 6 }, { name: '50 ml', price: '3690.00', cost: '1420.00', stock: 4, low: 6 }] },
  { category: 'Skincare', name: 'Quiet Morning Cleanser', image: '/images/products/cleanser.jpg', short: 'A low-foam amino-acid cleanser that leaves skin soft and comfortable.', description: 'A gentle gel-to-milk cleanser built on amino-acid surfactants and oat extract. It removes sunscreen and city residue without stripping the barrier.', ingredients: 'Aqua, Sodium Cocoyl Glycinate, Glycerin, Avena Sativa Kernel Extract, Betaine, Panthenol.', howToUse: 'Massage one pump over damp skin morning and evening, then rinse with lukewarm water.', variants: [{ name: '150 ml', price: '1190.00', cost: '460.00', stock: 46, low: 6 }] },
  { category: 'Skincare', name: 'Velvet Barrier Cream', image: '/images/products/cream.jpg', featured: true, short: 'A cushioning ceramide cream for dry, reactive or over-exfoliated skin.', description: 'Velvet Barrier Cream blends ceramides, cholesterol and fatty acids in a breathable cushion. It calms tightness and seals in hydration for up to twelve hours.', ingredients: 'Aqua, Caprylic/Capric Triglyceride, Glycerin, Ceramide NP, Cholesterol, Bisabolol, Squalane, Tocopherol.', howToUse: 'Warm a pearl-sized amount between fingertips and press over face and neck as the last step of your evening ritual.', variants: [{ name: '50 ml', price: '2290.00', cost: '890.00', stock: 29, low: 5 }] },
  { category: 'Skincare', name: 'Dew Light Essence', image: '/images/products/essence.jpg', short: 'A watery pre-serum essence with fermented rice and beta-glucan.', description: 'Dew Light Essence floods the surface layers with hydration, preparing skin to absorb the serums that follow. Ideal for humid mornings.', ingredients: 'Aqua, Oryza Sativa Ferment Filtrate, Beta-Glucan, Glycerin, Panthenol, Trehalose.', howToUse: 'Pat two to three layers into clean skin before serum.', variants: [{ name: '100 ml', price: '1690.00', cost: '620.00', stock: 33, low: 5 }] },
  { category: 'Skincare', name: 'Overnight Repair Oil', image: '/images/products/oil.jpg', short: 'A botanical facial oil with rosehip and sea buckthorn for overnight recovery.', description: 'A dry-touch oil that restores suppleness while you sleep. Rosehip supports tone, while sea buckthorn adds a soft golden glow.', ingredients: 'Rosa Canina Seed Oil, Hippophae Rhamnoides Fruit Oil, Squalane, Tocopherol, Bisabolol.', howToUse: 'Warm two to three drops and press over moisturiser at night.', variants: [{ name: '30 ml', price: '2890.00', cost: '1180.00', stock: 19, low: 4 }] },
  { category: 'Skincare', name: 'Mineral Calm Mist', image: '/images/products/mist.jpg', short: 'A fine thermal-water mist with zinc and magnesium to settle stressed skin.', description: 'Use after cleansing, after travel, or any time skin feels warm. The fine mist dries without residue.', ingredients: 'Aqua, Zinc PCA, Magnesium Sulfate, Panthenol, Allantoin.', howToUse: 'Hold 20 cm from the face and mist generously. Follow with moisturiser.', variants: [{ name: '100 ml', price: '990.00', cost: '350.00', stock: 52, low: 6 }] },
  { category: 'Skincare', name: 'Rose Quartz Facial Roller', image: '/images/products/roller.jpg', short: 'A hand-finished rose quartz roller for a cool morning massage.', description: 'A weighty, smooth rose quartz roller that pairs with your favourite oil or serum for a de-puffing facial massage.', ingredients: 'Rose quartz, brass frame.', howToUse: 'Roll gently from the centre of the face outwards and downwards along the neck. Store in the fridge for extra cooling.', variants: [{ name: 'One size', price: '1190.00', cost: '520.00', stock: 22, low: 5 }] },
  { category: 'Body Care', name: 'Hinoki Body Wash', image: '/images/products/body-wash.jpg', short: 'A quiet, woody body wash with hinoki and glycerin.', description: 'A low-foam body cleanser that leaves skin soft and lightly scented with hinoki, cedar and a hint of yuzu.', ingredients: 'Aqua, Cocamidopropyl Betaine, Glycerin, Chamaecyparis Obtusa Water, Panthenol.', howToUse: 'Massage over damp skin with hands or a cloth, then rinse.', variants: [{ name: '300 ml', price: '1290.00', cost: '510.00', stock: 41, low: 6 }] },
  { category: 'Body Care', name: 'Silk Body Lotion', image: '/images/products/body-lotion.jpg', featured: true, short: 'A fast-absorbing milk with shea and oat for comfortably soft skin.', description: 'Silk Body Lotion melts into skin without tackiness. Colloidal oat soothes dryness while shea butter seals in moisture.', ingredients: 'Aqua, Butyrospermum Parkii Butter, Glycerin, Avena Sativa Kernel Flour, Squalane, Tocopherol.', howToUse: 'Apply generously after bathing, paying attention to elbows and knees.', variants: [{ name: '250 ml', price: '1590.00', cost: '620.00', stock: 37, low: 5 }] },
  { category: 'Body Care', name: 'Sea Salt Body Polish', image: '/images/products/body-scrub.jpg', short: 'A mineral-rich sea salt polish in a nourishing oil base.', description: 'Fine sea salt buffs away dullness while sweet almond and jojoba oils leave a soft sheen. Rinses clean without greasiness.', ingredients: 'Maris Sal, Prunus Amygdalus Dulcis Oil, Simmondsia Chinensis Seed Oil, Tocopherol, Citrus Bergamia Peel Oil.', howToUse: 'Massage into damp skin in circular motions once or twice a week. Rinse thoroughly.', variants: [{ name: '250 ml', price: '1390.00', cost: '540.00', stock: 26, low: 5 }] },
  { category: 'Body Care', name: 'Botanical Hand Balm', image: '/images/products/balm.jpg', short: 'A pocket balm with shea and calendula for dry hands and cuticles.', description: 'Rich but never greasy, this balm absorbs quickly and comforts hands washed many times a day.', ingredients: 'Butyrospermum Parkii Butter, Helianthus Annuus Seed Oil, Cera Alba, Calendula Officinalis Extract, Tocopherol.', howToUse: 'Warm a small amount and massage into hands and cuticles whenever needed.', variants: [{ name: '50 ml', price: '690.00', cost: '240.00', stock: 64, low: 8 }] },
  { category: 'Body Care', name: 'Clay Detox Mask', image: '/images/products/clay.jpg', short: 'A kaolin and charcoal mask for congested back and shoulders.', description: 'A creamy mineral mask that draws out impurities without over-drying, with glycerin and aloe to keep skin comfortable.', ingredients: 'Kaolin, Charcoal Powder, Glycerin, Aloe Barbadensis Leaf Juice, Bentonite, Panthenol.', howToUse: 'Apply an even layer to clean, dry skin. Leave for 8–10 minutes, then rinse with warm water.', variants: [{ name: '100 ml', price: '1250.00', cost: '430.00', stock: 24, low: 5 }] },
  { category: 'Hair Care', name: 'Scalp Balance Shampoo', image: '/images/products/shampoo.jpg', short: 'A gentle daily shampoo with salicylic acid and rosemary for a fresh scalp.', description: 'Cleanses without stripping lengths, targeting product build-up and flakes at the scalp.', ingredients: 'Aqua, Sodium Cocoyl Isethionate, Glycerin, Salicylic Acid, Rosmarinus Officinalis Leaf Oil, Panthenol.', howToUse: 'Massage into wet scalp, leave for one minute, rinse. Follow with conditioner.', variants: [{ name: '300 ml', price: '1350.00', cost: '520.00', stock: 31, low: 5 }] },
  { category: 'Hair Care', name: 'Weightless Repair Conditioner', image: '/images/products/conditioner.jpg', short: 'A fine-hair friendly conditioner with hydrolysed rice protein.', description: 'Detangles and smooths without weight, strengthening fragile lengths with rice protein and betaine.', ingredients: 'Aqua, Behentrimonium Methosulfate, Cetearyl Alcohol, Hydrolyzed Rice Protein, Glycerin, Panthenol.', howToUse: 'Apply to mid-lengths and ends, leave for two minutes, rinse.', variants: [{ name: '300 ml', price: '1390.00', cost: '540.00', stock: 28, low: 5 }] },
  { category: 'Hair Care', name: 'Camellia Hair Oil', image: '/images/products/hair-oil.jpg', short: 'A featherlight camellia oil for glossy ends and a calm scalp ritual.', description: 'Pure camellia seed oil absorbs quickly to tame frizz and add shine. A few drops are enough for shoulder-length hair.', ingredients: 'Camellia Japonica Seed Oil, Simmondsia Chinensis Seed Oil, Tocopherol.', howToUse: 'Rub two to three drops between palms and smooth through damp ends. Use a little on dry ends as needed.', variants: [{ name: '50 ml', price: '1690.00', cost: '690.00', stock: 21, low: 5 }] },
  { category: 'Hair Care', name: 'Scalp Renewal Serum', image: '/images/products/scalp-serum.jpg', short: 'A leave-in scalp serum with caffeine and peptides.', description: 'A lightweight water-gel serum that revives the look of tired roots and soothes tightness between washes.', ingredients: 'Aqua, Caffeine, Glycerin, Copper Tripeptide-1, Panthenol, Menthol.', howToUse: 'Apply 6–8 drops to a clean, dry scalp and massage gently. Do not rinse.', variants: [{ name: '60 ml', price: '1890.00', cost: '760.00', stock: 17, low: 4 }] },
  { category: 'Fragrance', name: 'Serein Eau de Parfum', image: '/images/products/perfume.jpg', featured: true, short: 'A quiet signature: fig leaf, iris, cedarwood and soft amber.', description: 'Serein opens with cool fig leaf and bergamot, settles into powdered iris, and rests on a base of cedarwood, ambrette and skin musk. Made for close distance.', ingredients: 'Alcohol Denat., Parfum (Fragrance), Aqua, Limonene, Linalool, Citral.', howToUse: 'Spray once or twice onto pulse points. Do not rub.', variants: [{ name: '50 ml', price: '4200.00', cost: '1600.00', stock: 18, low: 4 }, { name: '100 ml', price: '5800.00', cost: '2200.00', stock: 9, low: 4 }] },
  { category: 'Fragrance', name: 'Fig & Cedar Room Mist', image: '/images/products/room-mist.jpg', short: 'A linen-safe room mist that makes any room feel calmer.', description: 'Green fig and dry cedar create the feeling of an open window. Use on curtains, linens and cushions.', ingredients: 'Aqua, Alcohol Denat., Parfum (Fragrance), PEG-40 Hydrogenated Castor Oil.', howToUse: 'Mist two or three times into the air or onto linens. Patch test fabrics first.', variants: [{ name: '200 ml', price: '1450.00', cost: '480.00', stock: 34, low: 6 }] },
  { category: 'Fragrance', name: 'Bergamot Hand Wash', image: '/images/products/hand-wash.jpg', short: 'A gentle gel hand wash with bergamot, cedar and glycerin.', description: 'A daily hand wash that cleans softly and leaves a refined, citrus-wood trail.', ingredients: 'Aqua, Sodium Lauroyl Methyl Isethionate, Glycerin, Cocamidopropyl Betaine, Parfum, Panthenol.', howToUse: 'Massage one pump onto wet hands, rinse well, follow with Botanical Hand Balm.', variants: [{ name: '300 ml', price: '1190.00', cost: '430.00', stock: 0, low: 5 }] },
  { category: 'Fragrance', name: 'Amber Night Candle', image: '/images/products/candle.jpg', short: 'A hand-poured soy candle with amber, tonka and smoked cedar.', description: 'Forty hours of a warm, low fragrance throw — amber resin and tonka softened by smoked cedar. Poured in small batches.', ingredients: 'Soy wax, cotton wick, Parfum (Fragrance), essential oils.', howToUse: 'Trim the wick to 5 mm before each burn. Burn for 2–3 hours at a time on a heat-safe surface.', variants: [{ name: '220 g', price: '1890.00', cost: '720.00', stock: 27, low: 5 }] },
  { category: 'Wellness', name: 'Magnesium Sleep Balm', image: '/images/products/sleep-balm.jpg', short: 'A magnesium-rich balm for wrists, temples and shoulders before bed.', description: 'A calming evening balm with magnesium chloride, lavender and chamomile to support a wind-down ritual.', ingredients: 'Butyrospermum Parkii Butter, Magnesium Chloride, Cera Alba, Lavandula Angustifolia Oil, Chamomilla Recutita Extract.', howToUse: 'Massage a small amount into wrists, temples or shoulders 30 minutes before bed.', variants: [{ name: '60 ml', price: '890.00', cost: '310.00', stock: 48, low: 6 }] },
  { category: 'Wellness', name: 'Herbal Steam Blend', image: '/images/products/steam-blend.jpg', short: 'A loose herbal blend of lemongrass, mint and kaffir lime for steam rooms.', description: 'Add one scoop to a bowl of hot water for an at-home facial steam, or use in a sauna bucket.', ingredients: 'Cymbopogon Citratus, Mentha Piperita, Citrus Hystrix Leaf, Zingiber Officinale Root.', howToUse: 'Place one tablespoon in a bowl of hot water. Lean over at a comfortable distance and breathe for 5–8 minutes.', variants: [{ name: '120 g', price: '790.00', cost: '260.00', stock: 39, low: 6 }] },
  { category: 'Wellness', name: 'Aromatherapy Pulse Oil', image: '/images/products/pulse-oil.jpg', short: 'A roll-on blend of frankincense, vetiver and sweet orange.', description: 'A grounding pulse-point oil in a rollerball bottle, small enough for a desk drawer or carry-on.', ingredients: 'Simmondsia Chinensis Seed Oil, Boswellia Carterii Oil, Vetiveria Zizanoides Oil, Citrus Sinensis Peel Oil.', howToUse: 'Roll onto inner wrists and inhale slowly. Patch test before first use.', variants: [{ name: '10 ml', price: '950.00', cost: '320.00', stock: 43, low: 6 }] },
  { category: 'Wellness', name: 'Daily Greens Elixir', image: '/images/products/greens.jpg', short: 'A crisp green blend with barley grass, matcha and ginger.', description: 'A gently sweetened sachet to stir into cold water each morning. No artificial colours or sweeteners.', ingredients: 'Barley Grass Powder, Matcha, Spirulina, Ginger Root Extract, Monk Fruit Extract.', howToUse: 'Empty one sachet into 250 ml of cold water, stir or shake well, and drink within 30 minutes.', variants: [{ name: '30 sachets', price: '1490.00', cost: '620.00', stock: 30, low: 5 }] },
  { category: 'Wellness', name: 'Calm Adaptogen Tea', image: '/images/products/tea.jpg', short: 'A caffeine-free evening blend of lemon balm, ashwagandha and rose.', description: 'Loose-leaf botanicals for a quiet cup after dinner. Floral, soft and naturally caffeine-free.', ingredients: 'Melissa Officinalis, Withania Somnifera Root, Rosa Canina Petals, Chamomilla Recutita Flower.', howToUse: 'Steep one teaspoon in freshly boiled water for 4–5 minutes. Enjoy up to two cups in the evening.', variants: [{ name: '20 bags', price: '650.00', cost: '220.00', stock: 58, low: 8 }] },
  { category: 'Wellness', name: 'Linen Wellness Eye Pillow', image: '/images/products/eye-pillow.jpg', short: 'A weighty flaxseed and lavender eye pillow in washed linen.', description: 'Rest over the eyes during savasana or before sleep. The gentle weight and lavender aroma help soften the day.', ingredients: 'Washed linen cover, flaxseed, organic lavender buds.', howToUse: 'Rest over closed eyes for 10–15 minutes. Spot clean only. Cover is removable and washable.', variants: [{ name: 'One size', price: '1190.00', cost: '430.00', stock: 23, low: 5 }] },
  { category: 'Wellness', name: 'Ceramic Aroma Diffuser', image: '/images/products/diffuser.jpg', short: 'A matte stoneware diffuser for reed or ultrasonic use.', description: 'A quiet stoneware vessel glazed in warm chalk, designed to sit unobtrusively on a bedside table.', ingredients: 'Stoneware ceramic, natural reeds.', howToUse: 'Add 10–15 drops of essential oil to the ceramic well or use with your preferred diffuser base. Wipe clean with a damp cloth.', variants: [{ name: 'One size', price: '2590.00', cost: '1050.00', stock: 14, low: 4 }] },
  { category: 'Wellness', name: 'Gua Sha Stone', image: '/images/products/guasha.jpg', short: 'A hand-polished stone for facial massage with your evening oil.', description: 'A smooth, palm-sized contour with a comb edge for jaw and neck, finished by hand in small batches.', ingredients: 'Natural stone.', howToUse: 'Apply a few drops of facial oil first. Use light upward strokes along the jaw, cheek and neck for 3–5 minutes.', variants: [{ name: 'One size', price: '790.00', cost: '280.00', stock: 36, low: 6 }] },
];

const SERVICES: Array<{
  category: string;
  name: string;
  image: string;
  featured?: boolean;
  duration: number;
  buffer: number;
  price: string;
  deposit: string;
  short: string;
  description: string;
}> = [
  { category: 'Facials', name: 'Signature Radiance Facial', image: '/images/services/facial.jpg', featured: true, duration: 60, buffer: 15, price: '2800.00', deposit: '800.00', short: 'A restorative facial with double cleanse, enzyme and lymphatic massage.', description: 'Our signature facial begins with a slow cleanse and skin analysis, followed by a fruit-enzyme exfoliation, a pressure-point facial massage and a tailored mask. Skin leaves supple, calm and luminous — with no downtime.' },
  { category: 'Facials', name: 'Deep Cleansing Facial', image: '/images/services/deep-cleansing.jpg', duration: 75, buffer: 15, price: '3200.00', deposit: '900.00', short: 'A thorough reset for congested or oily skin, with gentle extractions.', description: 'Designed for congested pores and dull texture, this treatment combines warm compresses, enzymatic softening, careful extractions and a calming clay mask. Finished with a barrier-supporting moisturiser and SPF.' },
  { category: 'Facials', name: 'Express Glow Facial', image: '/images/services/express.jpg', duration: 45, buffer: 10, price: '1900.00', deposit: '500.00', short: 'A 45-minute lift for tired skin before dinner, a shoot or a flight.', description: 'A focused treatment with cleanse, gentle exfoliation, a lifting facial massage and a hydro-gel mask. Ideal for a mid-week reset or before an event.' },
  { category: 'Advanced Skin', name: 'Skin Rejuvenation Therapy', image: '/images/services/rejuvenation.jpg', featured: true, duration: 90, buffer: 15, price: '4500.00', deposit: '1200.00', short: 'A 90-minute protocol pairing gentle resurfacing with barrier repair.', description: 'This advanced protocol layers a low-pH resurfacing step with soothing LED light, a peptide infusion and a restorative mask. Recommended as a course of three, four weeks apart. Not suitable during pregnancy or with active dermatitis.' },
  { category: 'Advanced Skin', name: 'Gentle Peel & Renew', image: '/images/services/peel.jpg', duration: 60, buffer: 15, price: '3500.00', deposit: '1000.00', short: 'A luminous mandelic and lactic peel with a calming finish.', description: 'A medium-strength superficial peel that smooths texture and evens tone with minimal downtime. Includes a patch test, post-peel cooling mask and a simple home-care plan.' },
  { category: 'Massage', name: 'Relaxing Aroma Massage', image: '/images/services/massage.jpg', featured: true, duration: 60, buffer: 15, price: '2200.00', deposit: '600.00', short: 'Slow, flowing pressure with your choice of three botanical blends.', description: 'Long, rhythmic strokes and warm oils ease muscular tension and settle the nervous system. Choose from Grounding (vetiver and cedar), Clear (eucalyptus and mint) or Rest (lavender and chamomile).' },
  { category: 'Massage', name: 'Deep Tissue Recovery', image: '/images/services/deep-tissue.jpg', duration: 90, buffer: 15, price: '3200.00', deposit: '900.00', short: 'Focused therapeutic work for shoulders, lower back and tired legs.', description: 'A firmer, slower massage using forearms, elbows and palms to release persistent tension. Best for desk-bound shoulders and active bodies. Pressure is adjusted to your comfort throughout.' },
  { category: 'Massage', name: 'Head, Neck & Shoulder Release', image: '/images/services/head-neck.jpg', duration: 45, buffer: 10, price: '1500.00', deposit: '0.00', short: 'A targeted 45-minute reset for desk-bound necks and busy minds.', description: 'A seated or table treatment focusing on the scalp, jaw, neck, shoulders and upper back. Includes a warm herbal compress and simple stretches you can repeat at home.' },
  { category: 'Body Rituals', name: 'Sea Salt Body Polish', image: '/images/services/body-polish.jpg', duration: 60, buffer: 15, price: '2600.00', deposit: '700.00', short: 'A full-body mineral polish followed by a warm oil application.', description: 'Sea salt and botanical oils buff the whole body, followed by a warm rinse and a nourishing lotion massage. Skin is left smooth, soft and ready for the day.' },
  { category: 'Body Rituals', name: 'Detox Clay Body Wrap', image: '/images/services/body-wrap.jpg', duration: 75, buffer: 15, price: '3000.00', deposit: '800.00', short: 'A warming clay wrap with dry brushing and a scalp massage.', description: 'Dry brushing prepares the skin for a mineral-rich clay wrap. While you rest wrapped and warm, enjoy a scalp massage; the treatment finishes with a hydrating body milk.' },
  { category: 'Wellness Journeys', name: 'Serein Half-Day Retreat', image: '/images/services/retreat.jpg', featured: true, duration: 180, buffer: 30, price: '7500.00', deposit: '2000.00', short: 'Three unhurried hours: massage, facial, steam and a private tea ritual.', description: 'Arrive to a private consultation and tea, then move through a 60-minute aroma massage, a 60-minute signature facial and a 30-minute herbal steam. A light seasonal lunch is served in the garden lounge afterwards.' },
  { category: 'Wellness Journeys', name: 'Couples Serenity Escape', image: '/images/services/couples.jpg', duration: 120, buffer: 30, price: '6800.00', deposit: '1800.00', short: 'A shared two-hour escape for two: aroma massage, scalp ritual and tea.', description: 'A side-by-side journey in our couples suite: 60-minute aroma massage for each guest, a 30-minute scalp and foot ritual, and a private tea service to finish. A thoughtful gift for anniversaries and slow weekends.' },
];

const STAFF_TEMPLATES = [
  { first: 'Narin', last: 'Thongchai', title: 'Lead Aesthetician', specialties: ['Facials', 'Skin longevity'], color: '#294C3D', services: [0, 1, 2, 3, 4, 10] },
  { first: 'Achara', last: 'Boonmee', title: 'Senior Skin Therapist', specialties: ['Advanced skin', 'Barrier health'], color: '#B18A61', services: [0, 1, 3, 4, 6, 11] },
  { first: 'Methawat', last: 'Srisuk', title: 'Aesthetician & Body Therapist', specialties: ['Facials', 'Body rituals'], color: '#6E7F68', services: [0, 2, 4, 8, 9, 10] },
  { first: 'Kannika', last: 'Rojana', title: 'Massage Therapist', specialties: ['Aroma massage', 'Deep tissue'], color: '#8A6F5A', services: [2, 5, 6, 7, 10, 11] },
  { first: 'Sommai', last: 'Prasert', title: 'Senior Massage Therapist', specialties: ['Therapeutic massage', 'Body rituals'], color: '#4F6B5D', services: [5, 6, 7, 8, 9, 11] },
  { first: 'Thidarat', last: 'Khamdee', title: 'Wellness Therapist', specialties: ['Aroma massage', 'Retreat hosting'], color: '#9C7B5B', services: [5, 6, 7, 10, 11] },
  { first: 'Pongsak', last: 'Inthara', title: 'Body & Massage Therapist', specialties: ['Deep tissue', 'Body rituals'], color: '#3F5A4B', services: [5, 6, 7, 8, 9, 10] },
  { first: 'Siriporn', last: 'Charoen', title: 'Wellness Therapist', specialties: ['Retreat hosting', 'Body rituals'], color: '#A1876B', services: [8, 9, 10, 11] },
  { first: 'Chalisa', last: 'Mekhala', title: 'Aesthetician & Wellness Therapist', specialties: ['Facials', 'Retreat hosting'], color: '#587163', services: [0, 2, 3, 10, 11] },
];

const CUSTOMER_NAMES = [
  'Pimchanok Ratanakul', 'Thanawat Kittisak', 'Araya Srisuk', 'Krit Jamikorn', 'Nicha Phatanachinda', 'Saran Chantra',
  'Maneerat Wongsa', 'Pawat Thienchai', 'Kanya Apisorn', 'Jirapat Meesuk', 'Lalita Boonmee', 'Nawin Sathorn',
  'Chatchai Pongpan', 'Benyapa Saelim', 'Tawan Rojana', 'Issara Khamdee', 'Sirin Worawat', 'Pataraporn Yindee',
  'Kittipong Sae-lim', 'Arisa Thongchai', 'Nopparat Chaiyo', 'Wilawan Pimchan', 'Teerapat Sombat', 'Sudarat Inthara',
  'Phurin Thavee', 'Chutima Rattana', 'Kritsana Phon', 'Piyada Maneerat', 'Anon Srisawat', 'Nattaya Kaewta',
  'Vachira Pongsak', 'Duangkamol Siri', 'Ratchanon Phum', 'Supansa Kitti', 'Kraisorn Thana', 'Manisa Chuen',
];

const REVIEWS = [
  { customerName: 'Pimchanok R.', caption: 'Signature Radiance Facial', quote: 'The studio feels like a deep exhale. My skin looked rested for days afterwards, and nothing felt rushed.' },
  { customerName: 'Thanawat K.', caption: 'Deep Tissue Recovery', quote: 'Finally a massage that listens. Firm where it needed to be, quiet throughout, and the tension in my shoulders eased for the first time in months.' },
  { customerName: 'Araya S.', caption: 'Serein Eau de Parfum', quote: 'Fig leaf and soft woods without shouting. I have worn nothing else since it arrived.' },
  { customerName: 'Nicha P.', caption: 'Serein Half-Day Retreat', quote: 'A proper pause. The tea, the steam, the facial — every detail was considered and I left feeling completely reset.' },
];

async function seed(): Promise<void> {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_SEED !== 'true') {
    throw new Error('Refusing to seed production without ALLOW_SEED=true.');
  }
  if (process.env.ALLOW_SEED !== 'true' && !['development', 'test'].includes(process.env.NODE_ENV ?? 'development')) {
    throw new Error('Seeding is restricted to development/demo environments. Set ALLOW_SEED=true to override explicitly.');
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required.');
  const { db, pool } = createDatabase(url, 10);

  try {
    const existing = await db.select({ id: schema.businesses.id }).from(schema.businesses).limit(1);
    if (existing.length > 0) {
      console.log('Database already contains seeded data. Nothing was changed.');
      console.log('To rebuild demo data, run explicitly: pnpm db:reset -- --yes && pnpm db:migrate && pnpm db:seed');
      return;
    }

    const today = DateTime.now().setZone(TZ).startOf('day');
    const now = new Date();
    const atLocal = (dayOffset: number, minutes: number): Date => today.plus({ days: dayOffset, minutes }).toUTC().toJSDate();

    const hashes = {
      owner: await hashPassword('Owner@12345!'),
      manager: await hashPassword('Manager@12345!'),
      receptionist: await hashPassword('Reception@12345!'),
      staff: await hashPassword('Staff@12345!'),
      customer: await hashPassword('Customer@12345!'),
    };

    await db.transaction(async (tx) => {
      // ── Business, branch, settings ──────────────────────────────────────
      await tx.insert(schema.businesses).values({
        id: BUSINESS_ID,
        name: 'SEREIN Studio',
        legalName: 'SEREIN Wellness Co., Ltd. (Demo)',
        timezone: TZ,
        currency: 'THB',
        email: 'hello@serein.example',
        phone: '+66 00 000 0000',
        address: 'Sukhumvit Soi 31, Watthana, Bangkok',
      });
      await tx.insert(schema.branches).values({
        id: BRANCH_ID,
        businessId: BUSINESS_ID,
        name: 'SEREIN Studio — Sukhumvit',
        code: 'SKV01',
        address: 'Sukhumvit Soi 31, Watthana, Bangkok',
        phone: '+66 00 000 0000',
        email: 'sukhumvit@serein.example',
      });

      // ── Admin and staff accounts ────────────────────────────────────────
      const ownerId = uid(10, 1);
      const managerId = uid(10, 2);
      const receptionistId = uid(10, 3);
      await tx.insert(schema.users).values([
        { id: ownerId, businessId: BUSINESS_ID, branchId: BRANCH_ID, email: 'owner@serein.example', passwordHash: hashes.owner, fullName: 'Ananya Srisuk', phone: '+66 00 000 0001', role: 'OWNER', emailVerifiedAt: now },
        { id: managerId, businessId: BUSINESS_ID, branchId: BRANCH_ID, email: 'manager@serein.example', passwordHash: hashes.manager, fullName: 'Kanya Pimchan', phone: '+66 00 000 0002', role: 'MANAGER', emailVerifiedAt: now },
        { id: receptionistId, businessId: BUSINESS_ID, branchId: BRANCH_ID, email: 'reception@serein.example', passwordHash: hashes.receptionist, fullName: 'Mali Chaiyo', phone: '+66 00 000 0003', role: 'RECEPTIONIST', emailVerifiedAt: now },
      ]);

      const staffRows: Array<{ id: string; userId: string; template: (typeof STAFF_TEMPLATES)[number]; index: number }> = [];
      for (let i = 0; i < STAFF_TEMPLATES.length; i += 1) {
        const template = STAFF_TEMPLATES[i];
        const userId = uid(11, i + 1);
        const staffId = uid(20, i + 1);
        const email = i === 0 ? 'narin@serein.example' : `staff${i + 1}@serein.example`;
        await tx.insert(schema.users).values({
          id: userId,
          businessId: BUSINESS_ID,
          branchId: BRANCH_ID,
          email,
          passwordHash: hashes.staff,
          fullName: `${template.first} ${template.last}`,
          phone: `+66 00 100 ${String(1000 + i)}`,
          role: 'STAFF',
          emailVerifiedAt: now,
        });
        await tx.insert(schema.staffProfiles).values({
          id: staffId,
          userId,
          businessId: BUSINESS_ID,
          branchId: BRANCH_ID,
          displayName: `${template.first} ${template.last}`,
          title: template.title,
          bio: `${template.first} brings a calm, considered approach to every treatment, with a focus on ${template.specialties.join(' and ').toLowerCase()}.`,
          specialties: template.specialties,
          color: template.color,
          isBookable: true,
          isActive: true,
        });
        staffRows.push({ id: staffId, userId, template, index: i });
      }

      // ── Categories and services ─────────────────────────────────────────
      const serviceCategoryIds = new Map<string, string>();
      for (let i = 0; i < SERVICE_CATEGORIES.length; i += 1) {
        const cat = SERVICE_CATEGORIES[i];
        const id = uid(30, i + 1);
        serviceCategoryIds.set(cat.key, id);
        await tx.insert(schema.serviceCategories).values({
          id,
          businessId: BUSINESS_ID,
          name: cat.name,
          slug: cat.key.toLowerCase().replaceAll(' ', '-'),
          description: cat.description,
          sortOrder: i,
        });
      }
      const serviceRows: Array<{ id: string; name: string; duration: number; buffer: number; price: string; deposit: string; category: string; image: string; index: number }> = [];
      for (let i = 0; i < SERVICES.length; i += 1) {
        const service = SERVICES[i];
        const id = uid(31, i + 1);
        serviceRows.push({ id, name: service.name, duration: service.duration, buffer: service.buffer, price: service.price, deposit: service.deposit, category: service.category, image: service.image, index: i });
        await tx.insert(schema.services).values({
          id,
          businessId: BUSINESS_ID,
          categoryId: serviceCategoryIds.get(service.category)!,
          name: service.name,
          slug: service.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
          shortDescription: service.short,
          description: service.description,
          imageUrl: service.image,
          durationMinutes: service.duration,
          bufferMinutes: service.buffer,
          price: service.price,
          depositAmount: service.deposit,
          isActive: true,
          isFeatured: Boolean(service.featured),
        });
      }
      for (const staff of staffRows) {
        const assigned = new Set(staff.template.services.map((serviceIndex) => serviceRows[serviceIndex].id));
        for (const serviceId of assigned) {
          await tx.insert(schema.staffServices).values({ staffId: staff.id, serviceId });
        }
      }

      // ── Schedules, breaks and time off ──────────────────────────────────
      const shiftPatterns = [
        { days: [1, 2, 3, 4, 5, 6], start: '10:00', end: '19:00', breakStart: '13:00', breakEnd: '14:00' },
        { days: [0, 2, 3, 4, 5, 6], start: '11:00', end: '20:00', breakStart: '14:00', breakEnd: '15:00' },
        { days: [0, 1, 2, 3, 4, 5], start: '10:30', end: '19:30', breakStart: '13:30', breakEnd: '14:30' },
      ];
      const staffScheduleMap = new Map<string, { days: number[]; start: number; end: number; breakStart: number; breakEnd: number }>();
      for (const staff of staffRows) {
        const shift = shiftPatterns[staff.index % shiftPatterns.length];
        staffScheduleMap.set(staff.id, { days: shift.days, start: timeToMinutes(shift.start), end: timeToMinutes(shift.end), breakStart: timeToMinutes(shift.breakStart), breakEnd: timeToMinutes(shift.breakEnd) });
        await tx.insert(schema.staffSchedules).values(
          shift.days.map((dayOfWeek) => ({ id: randomUUID(), staffId: staff.id, dayOfWeek, startTime: `${shift.start}:00`, endTime: `${shift.end}:00`, isActive: true })),
        );
        await tx.insert(schema.staffBreaks).values(
          shift.days.map((dayOfWeek) => ({ id: randomUUID(), staffId: staff.id, dayOfWeek, startTime: `${shift.breakStart}:00`, endTime: `${shift.breakEnd}:00`, label: 'Team break' })),
        );
      }
      const blockedDateForStaff8 = today.plus({ days: 7 }).toISODate()!;
      await tx.insert(schema.staffTimeOff).values([
        {
          id: uid(41, 1),
          staffId: staffRows[8].id,
          startAt: today.plus({ days: 7 }).startOf('day').toUTC().toJSDate(),
          endAt: today.plus({ days: 8 }).startOf('day').toUTC().toJSDate(),
          type: 'LEAVE',
          status: 'APPROVED',
          reason: 'Annual leave — family trip',
          reviewedBy: managerId,
          reviewedAt: now,
        },
        {
          id: uid(41, 2),
          staffId: staffRows[6].id,
          startAt: today.plus({ days: 10, hours: 10 }).toUTC().toJSDate(),
          endAt: today.plus({ days: 10, hours: 19 }).toUTC().toJSDate(),
          type: 'TRAINING',
          status: 'PENDING',
          reason: 'Advanced body therapy workshop',
        },
      ]);

      // ── Product categories, products, variants, opening stock ───────────
      const productCategoryIds = new Map<string, string>();
      for (let i = 0; i < PRODUCT_CATEGORIES.length; i += 1) {
        const cat = PRODUCT_CATEGORIES[i];
        const id = uid(32, i + 1);
        productCategoryIds.set(cat.key, id);
        await tx.insert(schema.productCategories).values({
          id,
          businessId: BUSINESS_ID,
          name: cat.name,
          slug: cat.key.toLowerCase().replaceAll(' ', '-'),
          description: cat.description,
          imageUrl: cat.image,
          sortOrder: i,
        });
      }
      const variantState: Array<{
        id: string; productId: string; productName: string; variantName: string; sku: string; imageUrl: string; priceMinor: number; stock: number; reserved: number; isActive: boolean;
      }> = [];
      let variantSequence = 0;
      for (let i = 0; i < PRODUCTS.length; i += 1) {
        const product = PRODUCTS[i];
        const productId = uid(33, i + 1);
        await tx.insert(schema.products).values({
          id: productId,
          businessId: BUSINESS_ID,
          categoryId: productCategoryIds.get(product.category)!,
          name: product.name,
          slug: product.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
          shortDescription: product.short,
          description: product.description,
          imageUrl: product.image,
          ingredients: product.ingredients,
          howToUse: product.howToUse,
          isFeatured: Boolean(product.featured),
          isActive: true,
        });
        for (let v = 0; v < product.variants.length; v += 1) {
          const variant = product.variants[v];
          variantSequence += 1;
          const id = uid(34, variantSequence);
          const sku = `SER-${String(i + 1).padStart(3, '0')}${product.variants.length > 1 ? `-${v + 1}` : ''}`;
          await tx.insert(schema.productVariants).values({
            id,
            productId,
            name: variant.name,
            sku,
            barcode: `8850000${String(variantSequence).padStart(6, '0')}`,
            costPrice: variant.cost,
            sellingPrice: variant.price,
            stockQuantity: variant.stock,
            reservedQuantity: 0,
            lowStockThreshold: variant.low,
            isActive: true,
          });
          if (variant.stock > 0) {
            await tx.insert(schema.inventoryMovements).values({
              id: randomUUID(),
              variantId: id,
              type: 'PURCHASE_IN',
              quantity: variant.stock,
              reservedDelta: 0,
              stockBefore: 0,
              stockAfter: variant.stock,
              reservedBefore: 0,
              reservedAfter: 0,
              referenceType: 'SEED_OPENING',
              note: 'Opening stock (deterministic demo seed)',
              createdBy: ownerId,
            });
          }
          variantState.push({ id, productId, productName: product.name, variantName: variant.name, sku, imageUrl: product.image, priceMinor: money(variant.price), stock: variant.stock, reserved: 0, isActive: true });
        }
      }
      const variantById = new Map(variantState.map((variant) => [variant.id, variant]));

      // ── Suppliers ───────────────────────────────────────────────────────
      const suppliers = [
        { id: uid(35, 1), name: 'Bangkok Botanica Supply (Demo)', contactName: 'Khun Suda', email: 'orders@botanica.example', phone: '+66 00 200 0001', address: 'Bang Rak, Bangkok' },
        { id: uid(35, 2), name: 'Northern Harvest Lab (Demo)', contactName: 'Khun Prasit', email: 'hello@northernharvest.example', phone: '+66 00 200 0002', address: 'Nimman, Chiang Mai' },
        { id: uid(35, 3), name: 'Siam Glass & Vessel Co. (Demo)', contactName: 'Khun Wipa', email: 'sales@siamglass.example', phone: '+66 00 200 0003', address: 'Lat Krabang, Bangkok' },
      ];
      await tx.insert(schema.suppliers).values(suppliers.map((supplier) => ({ ...supplier, businessId: BUSINESS_ID })));

      // ── Customers, profiles, addresses, memberships ─────────────────────
      const customerIds: string[] = [];
      const customerNames: string[] = [];
      const customerAddress = new Map<string, Record<string, string>>();
      const districts = ['Watthana', 'Khlong Toei', 'Sathon', 'Phra Khanong', 'Bang Rak', 'Ratchathewi'];
      for (let i = 0; i < CUSTOMER_NAMES.length; i += 1) {
        const userId = uid(12, i + 1);
        const name = CUSTOMER_NAMES[i];
        const email = i === 0 ? 'customer@serein.example' : `customer${i}@serein.example`;
        customerIds.push(userId);
        customerNames.push(name);
        await tx.insert(schema.users).values({
          id: userId,
          businessId: BUSINESS_ID,
          branchId: BRANCH_ID,
          email,
          passwordHash: hashes.customer,
          fullName: name,
          phone: `+66 08 000 ${String(1000 + i)}`,
          role: 'CUSTOMER',
          emailVerifiedAt: now,
          createdAt: today.minus({ days: 60 - (i % 45) }).plus({ hours: 10 }).toUTC().toJSDate(),
        });
        await tx.insert(schema.customerProfiles).values({ id: uid(13, i + 1), userId, marketingOptIn: i % 3 === 0 });
        await tx.insert(schema.memberships).values({ id: uid(14, i + 1), customerId: userId });
        const district = districts[i % districts.length];
        const address = {
          recipientName: name,
          phone: `+66 08 000 ${String(1000 + i)}`,
          line1: `Demo Residence ${i + 1}, Sukhumvit Soi ${31 + (i % 9)}`,
          subdistrict: 'Khlong Tan Nuea',
          district,
          province: 'Bangkok',
          postalCode: `10${String(100 + (i % 40)).padStart(3, '0')}`,
        };
        customerAddress.set(userId, address);
        await tx.insert(schema.customerAddresses).values({
          id: uid(15, i + 1),
          customerId: userId,
          label: 'Home',
          ...address,
          isDefault: true,
        });
      }

      // ── Testimonials, coupons, rewards, messages ────────────────────────
      for (let i = 0; i < REVIEWS.length; i += 1) {
        await tx.insert(schema.testimonials).values({ id: uid(36, i + 1), businessId: BUSINESS_ID, ...REVIEWS[i], sortOrder: i });
      }
      const renewalSerumId = uid(33, 1);
      const couponRows = [
        { id: uid(37, 1), code: 'WELCOME10', name: 'Welcome to Serein', description: '10% off your first order, up to ฿300.', type: 'PERCENTAGE' as const, value: '10.00', minSpend: '500.00', maxDiscount: '300.00', scope: 'ALL' as const, targetId: null, usageLimit: 1000, perCustomerLimit: 1, membershipOnly: false, days: 90 },
        { id: uid(37, 2), code: 'GLOW150', name: 'Glow ritual saving', description: '฿150 off orders over ฿1,000.', type: 'FIXED_AMOUNT' as const, value: '150.00', minSpend: '1000.00', maxDiscount: null, scope: 'ALL' as const, targetId: null, usageLimit: 300, perCustomerLimit: 2, membershipOnly: false, days: 60 },
        { id: uid(37, 3), code: 'MEMBER15', name: 'Member evenings', description: 'Members save 15% (up to ฿400) on orders over ฿800.', type: 'PERCENTAGE' as const, value: '15.00', minSpend: '800.00', maxDiscount: '400.00', scope: 'ALL' as const, targetId: null, usageLimit: 200, perCustomerLimit: 1, membershipOnly: true, days: 60 },
        { id: uid(37, 4), code: 'SERENITY200', name: 'Serenity service credit', description: '฿200 off any treatment over ฿1,500.', type: 'FIXED_AMOUNT' as const, value: '200.00', minSpend: '1500.00', maxDiscount: null, scope: 'SERVICE' as const, targetId: null, usageLimit: 150, perCustomerLimit: 2, membershipOnly: false, days: 90 },
        { id: uid(37, 5), code: 'SKINLOVE20', name: 'Renewal Serum ritual', description: '20% off Renewal Serum (up to ฿600).', type: 'PERCENTAGE' as const, value: '20.00', minSpend: '1000.00', maxDiscount: '600.00', scope: 'PRODUCT' as const, targetId: renewalSerumId, usageLimit: 100, perCustomerLimit: 1, membershipOnly: false, days: 45 },
      ];
      for (const coupon of couponRows) {
        await tx.insert(schema.coupons).values({
          id: coupon.id,
          businessId: BUSINESS_ID,
          code: coupon.code,
          name: coupon.name,
          description: coupon.description,
          type: coupon.type,
          value: coupon.value,
          minSpend: coupon.minSpend,
          maxDiscount: coupon.maxDiscount,
          scope: coupon.scope,
          targetId: coupon.targetId,
          startsAt: now,
          endsAt: new Date(now.getTime() + coupon.days * 86_400_000),
          usageLimit: coupon.usageLimit,
          perCustomerLimit: coupon.perCustomerLimit,
          membershipOnly: coupon.membershipOnly,
          isActive: true,
        });
      }
      await tx.insert(schema.rewards).values([
        { id: uid(38, 1), businessId: BUSINESS_ID, name: '฿150 off your next ritual', description: 'A ฿150 credit for any order or treatment over ฿800.', pointsCost: 300, value: '150.00', minSpend: '800.00', validityDays: 30 },
        { id: uid(38, 2), businessId: BUSINESS_ID, name: '฿400 off a wellness escape', description: 'A ฿400 credit for any order or treatment over ฿2,000.', pointsCost: 700, value: '400.00', minSpend: '2000.00', validityDays: 45 },
        { id: uid(38, 3), businessId: BUSINESS_ID, name: '฿250 quiet evening credit', description: 'A ฿250 credit for any order or treatment over ฿1,200.', pointsCost: 500, value: '250.00', minSpend: '1200.00', validityDays: 30 },
      ]);

      // ── Appointments and their payments ─────────────────────────────────
      let aSeq = 0;
      for (let offset = -30; offset <= 12; offset += 1) {
        const localDate = today.plus({ days: offset });
        const dayOfWeek = localDate.weekday % 7;
        const isoDate = localDate.toISODate()!;
        for (const staff of staffRows) {
          const schedule = staffScheduleMap.get(staff.id)!;
          if (!schedule.days.includes(dayOfWeek)) continue;
          if (staff.index === 8 && isoDate === blockedDateForStaff8) continue;
          const seedNum = (offset + 30) * 13 + staff.index * 7;
          const count = offset < 0 ? (seedNum % 10 < 3 ? 0 : seedNum % 10 === 3 ? 2 : 1) : seedNum % 10 < 3 ? 0 : 1;
          if (count === 0) continue;
          const staffServiceIndices = staff.template.services;
          let cursor = schedule.start + (seedNum % 4) * 30;
          let createdForStaff = 0;
          let serviceAttempt = 0;
          while (createdForStaff < count && serviceAttempt < staffServiceIndices.length + 3) {
            const serviceIndex = staffServiceIndices[(seedNum + serviceAttempt) % staffServiceIndices.length];
            serviceAttempt += 1;
            const service = serviceRows[serviceIndex];
            if (cursor < schedule.start) cursor = schedule.start;
            if (cursor < schedule.breakEnd && cursor + service.duration + service.buffer > schedule.breakStart) cursor = schedule.breakEnd;
            if (cursor + service.duration + service.buffer > schedule.end) break;
            const startMinutes = cursor;
            const startAt = atLocal(offset, startMinutes);
            const endAt = new Date(startAt.getTime() + service.duration * 60_000);
            const bufferEndAt = new Date(endAt.getTime() + service.buffer * 60_000);

            let status: string;
            if (offset < 0) {
              const h = (seedNum + createdForStaff * 3) % 20;
              status = h < 14 ? 'COMPLETED' : h < 17 ? 'NO_SHOW' : 'CANCELLED';
            } else if (offset === 0) {
              status = startAt.getTime() < now.getTime() ? 'COMPLETED' : 'CONFIRMED';
            } else {
              status = (seedNum + createdForStaff * 5) % 10 < 2 ? 'PENDING_PAYMENT' : 'CONFIRMED';
            }
            const customerIndex = (seedNum + createdForStaff * 5) % customerIds.length;
            const customerId = customerIds[customerIndex];
            const priceMinor = money(service.price);
            const configuredDeposit = money(service.deposit);
            const payable = configuredDeposit > 0 ? configuredDeposit : priceMinor;
            const appointmentId = randomUUID();
            const appointmentNumber = `SA-SEED-${String(aSeq + 1).padStart(4, '0')}`;
            let paidAmountMinor = 0;
            let paymentRow: typeof schema.payments.$inferInsert | null = null;
            if (status === 'PENDING_PAYMENT') {
              paymentRow = {
                id: randomUUID(), businessId: BUSINESS_ID, branchId: BRANCH_ID, paymentNumber: `PAY-SEED-A${String(aSeq + 1).padStart(4, '0')}`, customerId, appointmentId, purpose: configuredDeposit > 0 ? 'DEPOSIT' : 'BALANCE', method: aSeq % 3 === 0 ? 'PROMPTPAY_QR' : aSeq % 3 === 1 ? 'BANK_TRANSFER' : 'SANDBOX_CARD', provider: 'sandbox', status: 'PENDING', amount: dec(payable), reference: `REF-SEED-A${String(aSeq + 1).padStart(4, '0')}`, qrPayload: aSeq % 3 === 0 ? `SEREIN-SANDBOX-PROMPTPAY|ref=REF-SEED-A${aSeq + 1}|amount=${dec(payable)}|merchant=0000000000000|purpose=DEPOSIT` : null,
              };
            } else if (status === 'CONFIRMED' || status === 'COMPLETED') {
              paidAmountMinor = payable;
              const paidAt = new Date(startAt.getTime() - 12 * 3_600_000);
              paymentRow = {
                id: randomUUID(), businessId: BUSINESS_ID, branchId: BRANCH_ID, paymentNumber: `PAY-SEED-A${String(aSeq + 1).padStart(4, '0')}`, customerId, appointmentId, purpose: configuredDeposit > 0 ? 'DEPOSIT' : 'BALANCE', method: aSeq % 3 === 0 ? 'PROMPTPAY_QR' : aSeq % 3 === 1 ? 'BANK_TRANSFER' : 'SANDBOX_CARD', provider: 'sandbox', status: 'APPROVED', amount: dec(payable), reference: `REF-SEED-A${String(aSeq + 1).padStart(4, '0')}`, transferReference: `DEMO-ATR-${String(aSeq + 1).padStart(5, '0')}`, submittedAt: new Date(paidAt.getTime() - 3_600_000), reviewedBy: receptionistId, reviewedAt: paidAt, paidAt,
              };
            }
            await tx.insert(schema.appointments).values({
              id: appointmentId,
              businessId: BUSINESS_ID,
              branchId: BRANCH_ID,
              appointmentNumber,
              customerId,
              staffId: staff.id,
              serviceId: service.id,
              serviceName: service.name,
              durationMinutes: service.duration,
              bufferMinutes: service.buffer,
              startAt,
              endAt,
              bufferEndAt,
              status: status as any,
              price: service.price,
              discountAmount: '0.00',
              totalAmount: service.price,
              depositAmount: dec(payable),
              paidAmount: dec(paidAmountMinor),
              customerNotes: createdForStaff === 0 && customerIndex % 4 === 0 ? 'First visit — please explain the aftercare steps.' : null,
              paymentDueAt: status === 'PENDING_PAYMENT' ? new Date(now.getTime() + 30 * 60_000) : null,
              checkedInAt: status === 'COMPLETED' ? new Date(startAt.getTime() - 10 * 60_000) : null,
              startedAt: status === 'COMPLETED' ? startAt : null,
              completedAt: status === 'COMPLETED' ? endAt : null,
              cancelledAt: status === 'CANCELLED' ? new Date(startAt.getTime() - 24 * 3_600_000) : null,
              cancelReason: status === 'CANCELLED' ? 'Customer rescheduled to a later date' : null,
              createdAt: new Date(startAt.getTime() - 3 * 86_400_000),
            });
            await tx.insert(schema.appointmentItems).values({
              id: randomUUID(), appointmentId, itemType: 'SERVICE', serviceId: service.id, name: service.name, durationMinutes: service.duration, unitPrice: service.price, quantity: 1, lineTotal: service.price,
            });
            const history: Array<{ from: string | null; to: string; note: string; at: Date }> = [];
            if (status === 'PENDING_PAYMENT') history.push({ from: null, to: 'PENDING_PAYMENT', note: 'Appointment created; awaiting deposit payment', at: new Date(startAt.getTime() - 3 * 86_400_000) });
            else {
              history.push({ from: null, to: 'PENDING_PAYMENT', note: 'Appointment created', at: new Date(startAt.getTime() - 3 * 86_400_000) });
              history.push({ from: 'PENDING_PAYMENT', to: 'CONFIRMED', note: 'Deposit approved (seeded demo)', at: new Date(startAt.getTime() - 12 * 3_600_000 - 60_000) });
              if (status === 'COMPLETED') {
                history.push({ from: 'CONFIRMED', to: 'CHECKED_IN', note: 'Customer checked in', at: new Date(startAt.getTime() - 10 * 60_000) });
                history.push({ from: 'CHECKED_IN', to: 'IN_SERVICE', note: 'Treatment started', at: startAt });
                history.push({ from: 'IN_SERVICE', to: 'COMPLETED', note: 'Treatment completed', at: endAt });
              } else if (status === 'NO_SHOW') history.push({ from: 'CONFIRMED', to: 'NO_SHOW', note: 'Customer did not arrive', at: new Date(startAt.getTime() + 20 * 60_000) });
              else if (status === 'CANCELLED') history.push({ from: 'CONFIRMED', to: 'CANCELLED', note: 'Customer rescheduled to a later date', at: new Date(startAt.getTime() - 24 * 3_600_000) });
            }
            for (const entry of history) {
              await tx.insert(schema.appointmentStatusHistory).values({ id: randomUUID(), appointmentId, fromStatus: entry.from, toStatus: entry.to, note: entry.note, changedBy: status === 'PENDING_PAYMENT' ? customerId : receptionistId, createdAt: entry.at });
            }
            if (paymentRow) {
              await tx.insert(schema.payments).values(paymentRow);
              const createdLogs: Array<{ action: string; from: string | null; to: string; actor: string | null; at: Date; metadata?: Record<string, unknown> }> = [
                { action: 'CREATED', from: null, to: 'PENDING', actor: customerId, at: new Date(startAt.getTime() - 3 * 86_400_000) },
              ];
              if (paymentRow.status === 'APPROVED' && paymentRow.paidAt) {
                createdLogs.push({ action: 'SUBMITTED', from: 'PENDING', to: 'SUBMITTED', actor: customerId, at: paymentRow.submittedAt ?? paymentRow.paidAt });
                createdLogs.push({ action: 'APPROVED', from: 'SUBMITTED', to: 'APPROVED', actor: receptionistId, at: paymentRow.paidAt, metadata: { sandbox: true, note: 'Seeded demo approval' } });
              }
              for (const log of createdLogs) {
                await tx.insert(schema.paymentAuditLogs).values({ id: randomUUID(), paymentId: paymentRow.id!, action: log.action, fromStatus: log.from, toStatus: log.to, actorId: log.actor, metadata: log.metadata ?? { seeded: true }, createdAt: log.at });
              }
            }
            aSeq += 1;
            createdForStaff += 1;
            cursor += Math.ceil((service.duration + service.buffer + 15) / 30) * 30;
          }
        }
      }

      // ── Orders, payments, stock movements, loyalty ──────────────────────
      const methodCycle = ['BANK_TRANSFER', 'PROMPTPAY_QR', 'SANDBOX_CARD'] as const;
      const welcomeUsed = new Set<string>();
      const orderSeqMax = 66;
      for (let seq = 1; seq <= orderSeqMax; seq += 1) {
        const offset = -((seq * 17) % 31); // 0 … -30 days
        const customerIndex = seq === 1 || seq === 2 ? 0 : seq % customerIds.length;
        const customerId = customerIds[customerIndex];
        const hash = (seq * 7 + 3) % 100;
        let status: string;
        if (seq === 1) status = 'PENDING_PAYMENT';
        else if (seq === 2) status = 'COMPLETED';
        else if (offset < -10) status = hash < 78 ? 'COMPLETED' : hash < 86 ? 'REFUNDED' : hash < 94 ? 'SHIPPED' : 'CANCELLED';
        else if (offset < -3) status = hash < 55 ? 'COMPLETED' : hash < 75 ? 'SHIPPED' : hash < 88 ? 'READY_FOR_PICKUP' : 'CANCELLED';
        else if (offset < 0) status = hash < 25 ? 'PAID' : hash < 60 ? 'PROCESSING' : hash < 80 ? 'READY_FOR_PICKUP' : 'SHIPPED';
        else status = hash < 35 ? 'PENDING_PAYMENT' : hash < 60 ? 'PAID' : hash < 85 ? 'PROCESSING' : 'READY_FOR_PICKUP';

        const fulfillmentType: 'DELIVERY' | 'PICKUP' = seq === 1 ? 'PICKUP' : seq === 2 ? 'DELIVERY' : status === 'READY_FOR_PICKUP' ? 'PICKUP' : status === 'SHIPPED' ? 'DELIVERY' : hash % 2 === 0 ? 'DELIVERY' : 'PICKUP';
        const itemCount = 1 + ((seq * 3) % 3);
        const chosen: Array<{ variantId: string; quantity: number }> = [];
        for (let k = 0; k < itemCount; k += 1) {
          const variant = variantState[(seq * 5 + k * 11 + 3) % variantState.length];
          if (chosen.some((item) => item.variantId === variant.id)) continue;
          const quantity = variant.stock - variant.reserved >= 2 && (seq + k) % 3 === 0 ? 2 : 1;
          if (variant.isActive && variant.stock - variant.reserved >= quantity) chosen.push({ variantId: variant.id, quantity });
        }
        if (chosen.length === 0) continue;

        const placedAt = atLocal(offset, 10 * 60 + ((seq * 37) % 540));
        const orderId = randomUUID();
        const orderNumber = `SO-SEED-${String(seq).padStart(4, '0')}`;
        const lines = chosen.map(({ variantId, quantity }) => {
          const variant = variantById.get(variantId)!;
          return { ...variant, variantId: variant.id, quantity, lineTotalMinor: variant.priceMinor * quantity };
        });
        const subtotalMinor = lines.reduce((sum, line) => sum + line.lineTotalMinor, 0);
        const shippingMinor = fulfillmentType === 'DELIVERY' && subtotalMinor < 150000 ? 6000 : 0;
        let discountMinor = 0;
        let couponId: string | null = null;
        let couponCode: string | null = null;
        if (!welcomeUsed.has(customerId) && subtotalMinor >= 50000 && (seq === 2 || hash % 5 === 0)) {
          discountMinor = Math.min(Math.round(subtotalMinor * 0.1), 30000);
          couponId = uid(37, 1);
          couponCode = 'WELCOME10';
          welcomeUsed.add(customerId);
        }
        const totalMinor = subtotalMinor - discountMinor + shippingMinor;
        const paidAt = new Date(placedAt.getTime() + (25 + (seq % 50)) * 60_000);
        const refundedAt = status === 'REFUNDED' ? new Date(paidAt.getTime() + 2 * 86_400_000) : null;
        const completedAt = status === 'COMPLETED' ? new Date(paidAt.getTime() + 20 * 3_600_000) : refundedAt ? new Date(refundedAt.getTime() - 20 * 3_600_000) : null;
        const paymentApproved = ['PAID', 'PROCESSING', 'READY_FOR_PICKUP', 'SHIPPED', 'COMPLETED', 'REFUNDED'].includes(status);
        const paymentId = randomUUID();
        const paymentNumber = `PAY-SEED-O${String(seq).padStart(4, '0')}`;
        const paymentStatus = status === 'PENDING_PAYMENT' ? (seq === 1 ? 'SUBMITTED' : 'PENDING') : status === 'CANCELLED' ? 'REJECTED' : status === 'REFUNDED' ? 'REFUNDED' : 'APPROVED';
        const method = methodCycle[seq % 3];

        await tx.insert(schema.orders).values({
          id: orderId,
          businessId: BUSINESS_ID,
          branchId: BRANCH_ID,
          orderNumber,
          customerId,
          status: status as any,
          fulfillmentType,
          subtotal: dec(subtotalMinor),
          discountTotal: dec(discountMinor),
          shippingTotal: dec(shippingMinor),
          total: dec(totalMinor),
          couponId,
          couponCode,
          shippingAddress: fulfillmentType === 'DELIVERY' ? customerAddress.get(customerId)! : null,
          customerNote: seq % 9 === 0 ? 'Please leave with the reception desk if I am not home.' : null,
          placedAt,
          paidAt: paymentApproved ? paidAt : null,
          completedAt,
          cancelledAt: status === 'CANCELLED' ? new Date(placedAt.getTime() + 3_600_000) : refundedAt,
          cancelReason: status === 'CANCELLED' ? 'Customer cancelled before payment' : status === 'REFUNDED' ? 'Demo refund — customer changed mind' : null,
          pointsAwardedAt: status === 'COMPLETED' ? completedAt : null,
          createdAt: placedAt,
        });

        for (const line of lines) {
          await tx.insert(schema.orderItems).values({
            id: randomUUID(),
            orderId,
            productId: line.productId,
            variantId: line.variantId,
            productName: line.productName,
            variantName: line.variantName,
            sku: line.sku,
            imageUrl: line.imageUrl,
            unitPrice: dec(line.priceMinor),
            quantity: line.quantity,
            lineTotal: dec(line.lineTotalMinor),
          });
        }
        if (couponId) {
          await tx.insert(schema.couponRedemptions).values({ id: randomUUID(), couponId, customerId, orderId, discountAmount: dec(discountMinor), createdAt: placedAt });
        }

        // Inventory movements & in-memory stock state
        const reserveAndMaybeCommit = async (line: (typeof lines)[number]) => {
          const state = variantById.get(line.variantId)!;
          const stockBefore = state.stock;
          const reservedBefore = state.reserved;
          const reservedAfterReserve = reservedBefore + line.quantity;
          await tx.insert(schema.inventoryMovements).values({
            id: randomUUID(), variantId: state.id, type: 'RESERVED', quantity: 0, reservedDelta: line.quantity, stockBefore, stockAfter: stockBefore, reservedBefore, reservedAfter: reservedAfterReserve, referenceType: 'ORDER', referenceId: orderId, note: `Reserved for order ${orderNumber}`, createdBy: customerId, createdAt: placedAt,
          });
          state.reserved = reservedAfterReserve;
          if (status === 'PENDING_PAYMENT' || status === 'CANCELLED') {
            if (status === 'CANCELLED') {
              state.reserved -= line.quantity;
              await tx.insert(schema.inventoryMovements).values({
                id: randomUUID(), variantId: state.id, type: 'RELEASED', quantity: 0, reservedDelta: -line.quantity, stockBefore: state.stock, stockAfter: state.stock, reservedBefore: state.reserved + line.quantity, reservedAfter: state.reserved, referenceType: 'ORDER', referenceId: orderId, note: `Reservation released — order ${orderNumber} cancelled`, createdBy: customerId, createdAt: new Date(placedAt.getTime() + 3_600_000),
              });
            }
            return;
          }
          const stockAfter = state.stock - line.quantity;
          state.stock = stockAfter;
          state.reserved -= line.quantity;
          await tx.insert(schema.inventoryMovements).values({
            id: randomUUID(), variantId: state.id, type: 'SALE_OUT', quantity: -line.quantity, reservedDelta: -line.quantity, stockBefore: state.stock + line.quantity, stockAfter, reservedBefore: state.reserved + line.quantity, reservedAfter: state.reserved, referenceType: 'ORDER', referenceId: orderId, note: `Order ${orderNumber} paid`, createdBy: receptionistId, createdAt: paidAt,
          });
        };
        for (const line of lines) await reserveAndMaybeCommit(line);

        // Payment + refund + audit logs
        const transferReference = paymentStatus === 'PENDING' || paymentStatus === 'REJECTED' ? null : seq === 1 ? 'DEMO-OTR-SUB-0001' : `DEMO-OTR-${String(seq).padStart(5, '0')}`;
        await tx.insert(schema.payments).values({
          id: paymentId,
          businessId: BUSINESS_ID,
          branchId: BRANCH_ID,
          paymentNumber,
          customerId,
          orderId,
          purpose: 'ORDER',
          method,
          provider: 'sandbox',
          status: paymentStatus,
          amount: dec(totalMinor),
          reference: `REF-SEED-O${String(seq).padStart(4, '0')}`,
          transferReference,
          qrPayload: method === 'PROMPTPAY_QR' && paymentStatus === 'PENDING' ? `SEREIN-SANDBOX-PROMPTPAY|ref=REF-SEED-O${seq}|amount=${dec(totalMinor)}|merchant=0000000000000|purpose=ORDER` : null,
          submittedAt: paymentStatus === 'SUBMITTED' ? new Date(placedAt.getTime() + 30 * 60_000) : paymentApproved ? new Date(paidAt.getTime() - 3_600_000) : null,
          reviewedBy: paymentApproved || paymentStatus === 'REJECTED' ? receptionistId : null,
          reviewedAt: paymentApproved ? paidAt : paymentStatus === 'REJECTED' ? new Date(placedAt.getTime() + 3_600_000) : null,
          rejectionReason: paymentStatus === 'REJECTED' ? 'Order cancelled before payment approval' : null,
          paidAt: paymentApproved ? paidAt : null,
          createdAt: placedAt,
        });
        await tx.insert(schema.paymentAuditLogs).values({ id: randomUUID(), paymentId, action: 'CREATED', fromStatus: null, toStatus: 'PENDING', actorId: customerId, metadata: { seeded: true, method }, createdAt: placedAt });
        if (paymentStatus === 'SUBMITTED') {
          await tx.insert(schema.paymentAuditLogs).values({ id: randomUUID(), paymentId, action: 'SUBMITTED', fromStatus: 'PENDING', toStatus: 'SUBMITTED', actorId: customerId, metadata: { seeded: true, transferReference }, createdAt: new Date(placedAt.getTime() + 30 * 60_000) });
        }
        if (paymentApproved) {
          await tx.insert(schema.paymentAuditLogs).values({ id: randomUUID(), paymentId, action: 'SUBMITTED', fromStatus: 'PENDING', toStatus: 'SUBMITTED', actorId: customerId, metadata: { seeded: true }, createdAt: new Date(paidAt.getTime() - 3_600_000) });
          await tx.insert(schema.paymentAuditLogs).values({ id: randomUUID(), paymentId, action: 'APPROVED', fromStatus: 'SUBMITTED', toStatus: 'APPROVED', actorId: receptionistId, metadata: { seeded: true, sandbox: true }, createdAt: paidAt });
        }
        if (paymentStatus === 'REJECTED') {
          await tx.insert(schema.paymentAuditLogs).values({ id: randomUUID(), paymentId, action: 'REJECTED', fromStatus: 'PENDING', toStatus: 'REJECTED', actorId: receptionistId, metadata: { seeded: true, reason: 'Order cancelled' }, createdAt: new Date(placedAt.getTime() + 3_600_000) });
        }
        if (status === 'REFUNDED' && refundedAt) {
          await tx.insert(schema.refunds).values({ id: randomUUID(), paymentId, orderId, amount: dec(totalMinor), reason: 'Demo refund — customer changed mind', status: 'COMPLETED', requestedBy: receptionistId, processedBy: receptionistId, createdAt: refundedAt, processedAt: refundedAt });
          await tx.insert(schema.paymentAuditLogs).values({ id: randomUUID(), paymentId, action: 'REFUNDED', fromStatus: 'APPROVED', toStatus: 'REFUNDED', actorId: receptionistId, metadata: { seeded: true, sandbox: true }, createdAt: refundedAt });
        }

        // Status history
        const hist: Array<{ from: string | null; to: string; note: string; at: Date }> = [{ from: null, to: 'PENDING_PAYMENT', note: 'Order placed', at: placedAt }];
        if (paymentApproved && paidAt) hist.push({ from: 'PENDING_PAYMENT', to: 'PAID', note: 'Payment approved (seeded demo)', at: paidAt });
        if (['PROCESSING', 'READY_FOR_PICKUP', 'SHIPPED', 'COMPLETED', 'REFUNDED'].includes(status)) hist.push({ from: 'PAID', to: 'PROCESSING', note: 'Order is being prepared', at: new Date(paidAt.getTime() + 2 * 3_600_000) });
        if (status === 'READY_FOR_PICKUP' || status === 'COMPLETED' || (status === 'REFUNDED' && fulfillmentType === 'PICKUP')) hist.push({ from: 'PROCESSING', to: 'READY_FOR_PICKUP', note: 'Ready for pickup', at: new Date(paidAt.getTime() + 5 * 3_600_000) });
        if (status === 'SHIPPED' || ((status === 'COMPLETED' || status === 'REFUNDED') && fulfillmentType === 'DELIVERY')) hist.push({ from: 'PROCESSING', to: 'SHIPPED', note: 'Handed to courier', at: new Date(paidAt.getTime() + 5 * 3_600_000) });
        if ((status === 'COMPLETED' || status === 'REFUNDED') && completedAt) hist.push({ from: fulfillmentType === 'DELIVERY' ? 'SHIPPED' : 'READY_FOR_PICKUP', to: 'COMPLETED', note: 'Order completed', at: completedAt });
        if (status === 'CANCELLED') hist.push({ from: 'PENDING_PAYMENT', to: 'CANCELLED', note: 'Customer cancelled before payment', at: new Date(placedAt.getTime() + 3_600_000) });
        if (status === 'REFUNDED' && refundedAt) hist.push({ from: 'COMPLETED', to: 'REFUNDED', note: 'Demo refund — customer changed mind', at: refundedAt });
        for (const entry of hist) {
          await tx.insert(schema.orderStatusHistory).values({ id: randomUUID(), orderId, fromStatus: entry.from, toStatus: entry.to, note: entry.note, changedBy: entry.to === 'PENDING_PAYMENT' ? customerId : receptionistId, createdAt: entry.at });
        }

        // Loyalty points for completed orders
        if (status === 'COMPLETED' && completedAt) {
          const points = Math.floor(totalMinor / 100 / 100);
          if (points > 0) {
            const [membership] = await tx.select().from(schema.memberships).where(eq(schema.memberships.customerId, customerId)).limit(1);
            await tx.insert(schema.loyaltyTransactions).values({
              id: randomUUID(), membershipId: membership.id, customerId, type: 'EARN', points, orderId, description: `Points earned from order ${orderNumber}`, expiresAt: new Date(completedAt.getTime() + 365 * 86_400_000), createdAt: completedAt,
            });
            const lifetime = membership.lifetimePoints + points;
            await tx.update(schema.memberships).set({ pointsBalance: membership.pointsBalance + points, lifetimePoints: lifetime, tier: lifetime >= 1500 ? 'GOLD' : lifetime >= 500 ? 'SILVER' : 'MEMBER' }).where(eq(schema.memberships.id, membership.id));
          }
        }
      }

      // ── Membership credits and demo redemption ──────────────────────────
      for (let i = 0; i < customerIds.length; i += 1) {
        const customerId = customerIds[i];
        const [membership] = await tx.select().from(schema.memberships).where(eq(schema.memberships.customerId, customerId)).limit(1);
        const bonus = i === 0 ? 600 : 100;
        const createdAt = today.minus({ days: 30 - (i % 20) }).plus({ hours: 9 }).toUTC().toJSDate();
        await tx.insert(schema.loyaltyTransactions).values({
          id: randomUUID(), membershipId: membership.id, customerId, type: 'ADJUST', points: bonus, description: i === 0 ? 'Demo membership welcome credit' : 'Welcome bonus — membership credit', createdBy: ownerId, createdAt,
        });
        const lifetime = membership.lifetimePoints + bonus;
        await tx.update(schema.memberships).set({ pointsBalance: membership.pointsBalance + bonus, lifetimePoints: lifetime, tier: lifetime >= 1500 ? 'GOLD' : lifetime >= 500 ? 'SILVER' : 'MEMBER' }).where(eq(schema.memberships.id, membership.id));
      }
      {
        const demoCustomerId = customerIds[0];
        const [membership] = await tx.select().from(schema.memberships).where(eq(schema.memberships.customerId, demoCustomerId)).limit(1);
        const rewardId = uid(38, 1);
        const reward = (await tx.select().from(schema.rewards).where(eq(schema.rewards.id, rewardId)).limit(1))[0];
        if (membership.pointsBalance >= reward.pointsCost) {
          const couponId = uid(37, 90);
          const redeemedAt = today.minus({ days: 2 }).plus({ hours: 15 }).toUTC().toJSDate();
          const expiresAt = new Date(redeemedAt.getTime() + 30 * 86_400_000);
          await tx.insert(schema.coupons).values({
            id: couponId, businessId: BUSINESS_ID, code: 'SR-DEMO01', name: 'Reward · ฿150 off your next ritual', description: 'Member reward redeemed for 300 points', type: 'FIXED_AMOUNT', value: '150.00', minSpend: '800.00', maxDiscount: '150.00', scope: 'ALL', startsAt: redeemedAt, endsAt: expiresAt, usageLimit: 1, perCustomerLimit: 1, membershipOnly: false, isActive: true, createdAt: redeemedAt,
          });
          const redemptionId = randomUUID();
          await tx.insert(schema.rewardRedemptions).values({ id: redemptionId, customerId: demoCustomerId, rewardId, rewardName: reward.name, pointsSpent: reward.pointsCost, couponId, status: 'ACTIVE', redeemedAt, expiresAt });
          await tx.insert(schema.loyaltyTransactions).values({ id: randomUUID(), membershipId: membership.id, customerId: demoCustomerId, type: 'REDEEM', points: -reward.pointsCost, description: `Redeemed reward: ${reward.name}`, createdAt: redeemedAt });
          await tx.update(schema.memberships).set({ pointsBalance: membership.pointsBalance - reward.pointsCost }).where(eq(schema.memberships.id, membership.id));
        }
      }

      // ── Notifications and contact messages ──────────────────────────────
      const demoCustomerId = customerIds[0];
      const staffOneUserId = staffRows[0].userId;
      const demoUpcoming = await tx.select().from(schema.appointments).where(eq(schema.appointments.customerId, demoCustomerId)).limit(40);
      const nextConfirmed = demoUpcoming.filter((a: any) => a.status === 'CONFIRMED' && a.startAt > now).sort((a: any, b: any) => a.startAt.getTime() - b.startAt.getTime())[0];
      const notificationRows: Array<typeof schema.notifications.$inferInsert> = [
        { id: randomUUID(), userId: demoCustomerId, type: 'WELCOME', title: 'Welcome to SEREIN', message: 'Your account is ready. Book a treatment or explore the collection.', link: '/account', createdAt: today.minus({ days: 20 }).toUTC().toJSDate() },
        { id: randomUUID(), userId: demoCustomerId, type: 'LOYALTY_EARNED', title: 'Membership credit added', message: 'Your demo membership has been credited with welcome points.', link: '/account/membership', createdAt: today.minus({ days: 10 }).toUTC().toJSDate() },
        { id: randomUUID(), userId: demoCustomerId, type: 'REWARD_REDEEMED', title: 'Reward ready to use', message: 'Use code SR-DEMO01 on your next order or booking.', link: '/account/membership', createdAt: today.minus({ days: 2 }).toUTC().toJSDate() },
        { id: randomUUID(), userId: ownerId, type: 'SYSTEM', title: 'Demo data seeded', message: 'Seeded demo dataset is ready for exploration.', link: '/admin', createdAt: now },
        { id: randomUUID(), userId: managerId, type: 'TIME_OFF_REQUEST', title: 'New leave request', message: 'Pongsak Inthara requested training leave.', link: '/admin/schedules', createdAt: today.minus({ hours: 5 }).toUTC().toJSDate() },
      ];
      if (nextConfirmed) {
        notificationRows.push({ id: randomUUID(), userId: demoCustomerId, type: 'APPOINTMENT_CONFIRMED', title: 'Appointment confirmed', message: `${nextConfirmed.serviceName} (${nextConfirmed.appointmentNumber}) is confirmed.`, link: `/account/appointments/${nextConfirmed.id}`, createdAt: today.minus({ days: 1 }).toUTC().toJSDate() });
        notificationRows.push({ id: randomUUID(), userId: staffOneUserId, type: 'NEW_APPOINTMENT', title: 'Upcoming appointment', message: `${nextConfirmed.serviceName} — ${nextConfirmed.appointmentNumber}`, link: '/staff', createdAt: today.minus({ days: 1 }).toUTC().toJSDate() });
      }
      await tx.insert(schema.notifications).values(notificationRows);
      await tx.insert(schema.contactMessages).values([
        { id: uid(39, 1), businessId: BUSINESS_ID, name: 'Lalita Boonmee', email: 'lalita@example.com', phone: '+66 08 000 2001', subject: 'Bridal party enquiry', message: 'Hello, I am looking for a morning of treatments for four people next month. Could you arrange a private booking?', status: 'NEW', createdAt: today.minus({ hours: 6 }).toUTC().toJSDate() },
        { id: uid(39, 2), businessId: BUSINESS_ID, name: 'Nawin Sathorn', email: 'nawin@example.com', subject: 'Retail stock question', message: 'Is the Velvet Barrier Cream suitable for use alongside a prescription retinoid?', status: 'READ', createdAt: today.minus({ days: 1 }).toUTC().toJSDate() },
        { id: uid(39, 3), businessId: BUSINESS_ID, name: 'Arisa Thongchai', email: 'arisa@example.com', subject: 'Gift voucher', message: 'Do you offer gift vouchers for the Half-Day Retreat? I would like to arrange one for my mother.', status: 'NEW', createdAt: today.minus({ days: 2 }).toUTC().toJSDate() },
      ]);
      // ── Customer reviews (mixed states so the moderation queue has content) ──
      const reviewTargets = await Promise.all([
        tx.select().from(schema.products).where(eq(schema.products.slug, 'renewal-serum')).limit(1),
        tx.select().from(schema.services).where(eq(schema.services.slug, 'signature-radiance-facial')).limit(1),
      ]);
      const reviewProduct = reviewTargets[0][0];
      const reviewService = reviewTargets[1][0];
      if (reviewProduct && reviewService) {
        const reviewCustomer = (index: number) => customerIds[index % customerIds.length];
        const reviewRows: Array<typeof schema.reviews.$inferInsert> = [
          { id: uid(40, 1), businessId: BUSINESS_ID, customerId: reviewCustomer(0), targetType: 'PRODUCT', targetId: reviewProduct.id, targetName: reviewProduct.name, rating: 5, comment: 'Three weeks in and the dry patches around my nose have settled. It layers under the barrier cream without pilling.', status: 'APPROVED', moderatedBy: ownerId, moderatedAt: today.minus({ days: 11 }).toUTC().toJSDate(), createdAt: today.minus({ days: 12 }).toUTC().toJSDate(), updatedAt: today.minus({ days: 11 }).toUTC().toJSDate() },
          { id: uid(40, 2), businessId: BUSINESS_ID, customerId: reviewCustomer(1), targetType: 'PRODUCT', targetId: reviewProduct.id, targetName: reviewProduct.name, rating: 4, comment: 'Quietly effective. Fewer dry patches by the second week and the finish is lighter than I expected.', status: 'APPROVED', moderatedBy: ownerId, moderatedAt: today.minus({ days: 8 }).toUTC().toJSDate(), createdAt: today.minus({ days: 9 }).toUTC().toJSDate(), updatedAt: today.minus({ days: 8 }).toUTC().toJSDate() },
          { id: uid(40, 3), businessId: BUSINESS_ID, customerId: reviewCustomer(2), targetType: 'PRODUCT', targetId: reviewProduct.id, targetName: reviewProduct.name, rating: 5, comment: 'My aesthetician talked me through the routine after the facial. Easy to follow and no irritation so far.', status: 'APPROVED', moderatedBy: ownerId, moderatedAt: today.minus({ days: 3 }).toUTC().toJSDate(), createdAt: today.minus({ days: 4 }).toUTC().toJSDate(), updatedAt: today.minus({ days: 3 }).toUTC().toJSDate() },
          { id: uid(40, 4), businessId: BUSINESS_ID, customerId: reviewCustomer(3), targetType: 'PRODUCT', targetId: reviewProduct.id, targetName: reviewProduct.name, rating: 4, comment: 'My third bottle. It is the one step I never skip on a late night, and a little goes a long way.', status: 'PENDING', createdAt: today.minus({ days: 1 }).toUTC().toJSDate(), updatedAt: today.minus({ days: 1 }).toUTC().toJSDate() },
          { id: uid(40, 5), businessId: BUSINESS_ID, customerId: reviewCustomer(4), targetType: 'PRODUCT', targetId: reviewProduct.id, targetName: reviewProduct.name, rating: 3, comment: 'The texture is lovely, though I expected a faster result than four weeks of steady use.', status: 'REJECTED', moderatedBy: ownerId, moderatedAt: today.minus({ days: 2 }).toUTC().toJSDate(), createdAt: today.minus({ days: 5 }).toUTC().toJSDate(), updatedAt: today.minus({ days: 2 }).toUTC().toJSDate() },
          { id: uid(40, 6), businessId: BUSINESS_ID, customerId: reviewCustomer(5), targetType: 'SERVICE', targetId: reviewService.id, targetName: reviewService.name, rating: 5, comment: 'The consultation before the facial was thorough and unhurried. My skin looked rested for days afterwards.', status: 'APPROVED', moderatedBy: ownerId, moderatedAt: today.minus({ days: 5 }).toUTC().toJSDate(), createdAt: today.minus({ days: 6 }).toUTC().toJSDate(), updatedAt: today.minus({ days: 5 }).toUTC().toJSDate() },
        ];
        await tx.insert(schema.reviews).values(reviewRows);
      }

      await tx.insert(schema.auditLogs).values({
        id: randomUUID(), businessId: BUSINESS_ID, actorId: ownerId, actorEmail: 'owner@serein.example', action: 'system.seeded', entityType: 'business', entityId: BUSINESS_ID, summary: `Deterministic demo dataset seeded (${orderSeqMax} orders, ${aSeq} appointments)`, createdAt: now,
      });
    });

    console.log('SEREIN demo data seeded successfully.');
    console.log('Demo accounts: owner@serein.example / Owner@12345!, manager@serein.example / Manager@12345!, reception@serein.example / Reception@12345!, narin@serein.example / Staff@12345!, customer@serein.example / Customer@12345!');
  } finally {
    await pool.end();
  }
}

seed().catch((error) => {
  console.error('Seed failed:', error);
  process.exit(1);
});
