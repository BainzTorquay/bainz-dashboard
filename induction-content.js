/* Bainz staff safety induction: the words staff read and sign (30 Nov 2026).
   ONE place for the content: /induction shows it and the signed PDF in Drive
   copies it, so the record always matches what the person saw. To change the
   induction, edit this file and bump VERSION (it is printed on every record).
   Parts: core = everyone, foh = front of house, kitchen = kitchen.
   Each section is { h: heading, video?: clip name in public/induction-videos, html: body } - simple HTML only (p, ul, li, b).
   Staff must watch every video in a part before they can tick that part. */

const VERSION = '1 December 2026 (walk-around checklist)';

const core = [
  { h: 'Your safety responsibilities', html: '<p>Under Victorian workplace health and safety law, Bainz Café must provide a safe workplace, and you must take reasonable care of your own safety and the safety of others. You must follow safety instructions, use the equipment provided, and report hazards and incidents. If you are unsure how to do something safely, stop and ask.</p>' },
  { h: 'Emergencies and evacuation', html: '<ul>'
    + '<li>If there is a fire, gas leak or other emergency, alert everyone, call 000 if needed, and leave the building calmly.</li>'
    + '<li><b>Assembly point: the footpath in front of the venue, by the painted Bainz sign.</b> Go straight there and stay until the person in charge has counted everyone.</li>'
    + '<li>Do not go back inside until you are told it is safe.</li>'
    + '<li>Help customers leave and point them to the assembly point.</li>'
    + '<li>Keep exits, doorways and the path to the assembly point clear at all times.</li>'
    + '</ul><p><b>Fire equipment</b></p><ul>'
    + '<li>Fire extinguishers: at the front door, at the back garage door, and in the kitchen to the left of the stove, beside the hand basin. All three are A:B(E) dry powder extinguishers.</li>'
    + '<li>Fire blanket: on the kitchen wall above the hand basin, under the paper towel dispenser. Pull both tabs down sharply to release it.</li>'
    + '<li>Only use fire equipment if it is safe and you have been shown how. Never put water on an oil or electrical fire.</li>'
    + '</ul>' },
  { h: 'First aid', html: '<ul>'
    + '<li>First aid kit: in the kitchen, opposite the tall fridge, under the bench on the floor.</li>'
    + '<li>First aiders: Tyler Shaw and Rebecca Parnham.</li>'
    + '<li>For any serious injury, call 000 first.</li>'
    + '<li>Tell the person in charge if you use anything from the kit, so it can be restocked.</li>'
    + '</ul>' },
  { h: 'Reporting incidents, injuries and near misses', video: '05-speak-up', html: '<ul>'
    + '<li>Tell Tyler, or the person in charge on your shift, straight away. They will contact Linda or Dan if needed.</li>'
    + '<li>Complete the incident form in Connecteam on the same day.</li>'
    + '<li>Report near misses too, even if nobody was hurt.</li>'
    + '<li>Serious incidents must be reported to WorkSafe Victoria by management. Do not disturb the scene of a serious incident unless it is needed to help someone or make the area safe.</li>'
    + '</ul>' },
  { h: 'Reporting hazards', html: '<p>If you see something unsafe, such as broken equipment, a damaged cord, a spill or a blocked exit, fix it if it is safe and easy to do, and tell the person in charge. Do not use equipment you think is faulty. Tag it and report it.</p>' },
  { h: 'Slips, trips, falls and footwear', video: '02-slips', html: '<ul>'
    + '<li><b>Uniform rule: non-slip, fully enclosed shoes must be worn on every shift.</b> No sandals, thongs, open-toe or canvas shoes. If you turn up in the wrong shoes, you may not be able to start your shift.</li>'
    + '<li>Clean up spills straight away and put out a wet floor sign.</li>'
    + '<li>Keep walkways, the cool room and storage areas tidy and free of boxes and cords.</li>'
    + '<li><b>Back of the venue: the concrete slope used to get to the cool room and the bins is very slippery when wet.</b> Walk slowly, keep your hands free where possible, and take extra care in rain or after hosing down.</li>'
    + '</ul>' },
  { h: 'Manual handling', video: '01-lifting', html: '<p>Common lifts include milk crates, oil drums, flour bags (up to about 20kg) and dishwasher trays.</p><ul>'
    + '<li>Bend your knees, keep the load close to your body, and do not twist while carrying.</li>'
    + '<li>Split heavy loads, such as milk crates, rather than lifting full stacks.</li>'
    + '<li>Ask for help with anything heavy or awkward.</li>'
    + '<li>Dishwasher trays are hot and wet. Let them cool briefly and watch for steam. <b>Never lift a heavily loaded tray out in one go:</b> open the dishwasher, slide the tray out, and unload the plates a few at a time.</li>'
    + '</ul>' },
  { h: 'Cool room', html: '<ul>'
    + '<li>Stack heavier items low and do not overload shelves.</li>'
    + '<li>Floors can be wet and slippery. Take care.</li>'
    + '<li>Know how to open the door from the inside. Tell someone if the door or release is not working.</li>'
    + '</ul>' },
  { h: 'Chemicals', video: '04-chemicals', html: '<ul>'
    + '<li>Only use cleaning chemicals as shown on the label and as trained.</li>'
    + '<li>Never mix chemicals or move them into unlabelled containers.</li>'
    + '<li><b>Never let the acid descalers come into contact with the dishwasher detergent.</b> The detergent contains chlorine, and together they give off toxic chlorine gas. Only Tyler, Dan or Rebecca descale the dishwasher, following the descaling card above the machine.</li>'
    + '<li>Wear gloves and other protective gear where the label says to.</li>'
    + '<li>Safety Data Sheets (SDS) for all chemicals: scan the QR code on the chemical posters to open them on your phone. They explain first aid, spills and safe use.</li>'
    + '<li>Store chemicals away from food. Keep the acid descalers in their own tub at one end of the chemical shelf, and the chlorine products (dishwasher detergent and toilet cleaner) at the other end.</li>'
    + '</ul>' },
  { h: 'Burns and hot surfaces', video: '03-burns', html: '<p>Hot water, the coffee machine, the dishwasher and kitchen equipment can all cause burns. Use cloths or gloves, warn others when carrying hot items, and run burns under cool running water for 20 minutes, then report it.</p>' },
  { h: 'Alcohol and drugs', html: '<p>You must not come to work, or work, while affected by alcohol or drugs. If you take medication that may affect your ability to work safely, tell the person in charge.</p>' },
  { h: 'Bullying, harassment and respect', video: '06-respect', html: '<p>Bainz Café does not accept bullying, harassment, sexual harassment or discrimination from staff or customers. If something happens to you or you see it, tell Tyler, Linda or Dan. Reports will be taken seriously and handled privately.</p>' },
  { h: 'Speaking up, training and supervision', html: '<ul>'
    + '<li>You have the right to raise any safety concern without getting in trouble. Tell Tyler, Linda or Dan.</li>'
    + '<li>If a task feels unsafe, stop and ask before carrying on.</li>'
    + '<li>New staff are trained using "tell me, show me, watch me": you are shown a task, then do it while someone watches, before doing it alone.</li>'
    + '<li>Young or new staff do not use strong chemicals, descale the dishwasher, or lift heavy loads alone until signed off.</li>'
    + '<li>Safety is a regular item at staff meetings. Bring up anything you have noticed.</li>'
    + '<li>If you are feeling unwell, overtired or stressed in a way that affects your work, tell the person in charge.</li>'
    + '</ul>' },
  { h: 'If you are injured at work', html: '<ul>'
    + '<li>Report every injury, however small, the same day (see Reporting incidents above).</li>'
    + '<li>You may be able to make a WorkCover claim. Ask Linda or Tyler for help with the forms.</li>'
    + '<li>The WorkSafe "If you’re injured at work" poster is displayed in the venue.</li>'
    + '<li>If you are injured, we will work with you on a safe return to work.</li>'
    + '</ul>' }
];

const foh = [
  { h: 'Coffee machine, grinders, hot water and steam', video: '07-coffee', html: '<ul>'
    + '<li>The group heads, steam wand and hot water tap are extremely hot. Keep hands and arms clear when running them.</li>'
    + '<li>Purge the steam wand into a cloth away from yourself and others, and wipe it straight after use.</li>'
    + '<li>Never leave a jug under the steam wand unattended, and do not overfill milk jugs.</li>'
    + '<li>Point the hot water tap away from you and fill cups slowly.</li>'
    + '<li>Only clean or backflush the machine the way you have been trained, and switch it off or let it cool where the cleaning steps say to.</li>'
    + '<li><b>Before cleaning a coffee grinder, always switch it off and pull the plug out of the power point.</b> Never put your fingers near the burrs while it is plugged in.</li>'
    + '<li>Report any leaks, damaged parts or electrical issues to the person in charge straight away.</li>'
    + '</ul>' },
  { h: 'Carrying hot drinks and food', video: '08-carrying', html: '<ul>'
    + '<li>Use a tray for more than two hot drinks.</li>'
    + '<li>Do not overload yourself with plates. Take two trips rather than one risky one.</li>'
    + '<li>Say "behind" or "hot" when moving past people, especially near the coffee machine and kitchen pass.</li>'
    + '<li>Watch for children, prams, bags and dogs on the floor and in the outdoor area.</li>'
    + '<li>Serve hot drinks for children away from the edge of the table and warn the parent.</li>'
    + '</ul>' },
  { h: 'Glass and crockery breakages', html: '<ul>'
    + '<li>Never pick up broken glass or crockery with bare hands. Use the dustpan and brush.</li>'
    + '<li>Wrap broken glass in paper or put it in a box before it goes in the bin, so whoever empties it is not cut.</li>'
    + '<li>If something breaks near food, coffee or the ice, throw out anything that may be contaminated.</li>'
    + '<li>Do not use chipped or cracked cups, glasses or plates. Remove them from service.</li>'
    + '</ul>' },
  { h: 'Knives and cutting', html: '<ul>'
    + '<li>Use a cutting board and the correct knife when cutting cakes, fruit or garnishes.</li>'
    + '<li>Never leave knives in the sink or under water. Wash and put them away straight after use.</li>'
    + '</ul>' },
  { h: 'Floors, tables and outdoor area', html: '<ul>'
    + '<li>Front of house floors get wet from drinks, ice and rain. Clean spills straight away and put out a wet floor sign.</li>'
    + '<li>Keep walkways between tables clear of chairs, high chairs, bags and boxes.</li>'
    + '<li>Check the outdoor area for hazards, such as unstable furniture or umbrellas in wind, and report them.</li>'
    + '</ul>' },
  { h: 'Cash handling and security', html: '<ul>'
    + '<li>Never count large amounts of cash at the counter in view of customers.</li>'
    + '<li>If someone demands money or threatens you, do not resist. Hand over the cash, stay calm, and call 000 once it is safe. Then tell the person in charge.</li>'
    + '<li>Your safety always comes before money or stock.</li>'
    + '</ul>' },
  { h: 'Difficult or aggressive customers', video: '09-customers', html: '<ul>'
    + '<li>Stay calm and polite and do not argue.</li>'
    + '<li>If a customer becomes aggressive, abusive or threatening, step back and get Tyler or the person in charge straight away.</li>'
    + '<li>Do not try to physically remove anyone. If you feel unsafe, move away and call 000.</li>'
    + '<li>Report the incident afterwards using the incident form in Connecteam.</li>'
    + '</ul>' },
  { h: 'Alcohol service', html: '<p>Alcohol is only served at functions. Only staff who are rostered on for the function and hold a current RSA certificate may serve alcohol. If you do not hold an RSA, pass any alcohol request to someone who does.</p>' }
];

const kitchen = [
  { h: 'Knives', video: '10-knives', html: '<ul>'
    + '<li>Use the right knife for the job and keep knives sharp. A blunt knife slips more easily.</li>'
    + '<li>Always cut on a board, and put a damp cloth under it so it does not slide.</li>'
    + '<li>Cut away from your body and keep your fingers tucked in.</li>'
    + '<li>Never try to catch a falling knife. Step back and let it fall.</li>'
    + '<li>Carry knives pointing down, by your side, and say "knife" or "sharp" when moving past people.</li>'
    + '<li>Never leave knives in the sink or under water. Wash, dry and put them away straight after use.</li>'
    + '</ul>' },
  { h: 'Heat, burns and hot surfaces', html: '<ul>'
    + '<li>Use dry oven cloths or gloves. A wet cloth transfers heat and can cause burns.</li>'
    + '<li>Turn pot and pan handles inward, away from the edge of the stove.</li>'
    + '<li>Say "hot" or "behind" when carrying hot pans, trays or liquids.</li>'
    + '<li>Open oven doors and lids away from your face to avoid steam.</li>'
    + '<li>For any burn, run it under cool running water for 20 minutes, then report it.</li>'
    + '</ul>' },
  { h: 'Hot oil and pan fires', video: '11-hot-oil', html: '<ul>'
    + '<li>Never leave a pan of hot oil unattended on the stove.</li>'
    + '<li>Dry food before it goes into hot oil, and lower it in gently, away from you, to avoid splashing.</li>'
    + '<li>Never put water near hot oil.</li>'
    + '<li>Let oil cool before moving or disposing of it.</li>'
    + '<li>If a pan catches fire, turn off the heat if safe, and cover it with a lid or the fire blanket (kitchen wall above the hand basin). Never use water and never move the pan. If it is not out straight away, evacuate and call 000.</li>'
    + '</ul>' },
  { h: 'Gas and electrical equipment', html: '<ul>'
    + '<li>Only use equipment you have been trained on.</li>'
    + '<li>If you smell gas, turn off the appliances if safe, do not use switches or flames, leave the building and tell the person in charge.</li>'
    + '<li>Keep cords away from water and heat, and report any damaged cords or plugs.</li>'
    + '<li>Switch off and unplug equipment before cleaning it, and let it cool first.</li>'
    + '<li>Guards on equipment, such as blenders and slicers, must stay in place. Never put your hands near moving blades.</li>'
    + '</ul>' },
  { h: 'Food safety', video: '12-food-safety', html: '<ul>'
    + '<li>All kitchen staff must hold a current Do Food Safely certificate, and complete the food safety training on Connecteam.</li>'
    + '<li>Wash your hands before starting, after handling raw food, rubbish or chemicals, and after breaks.</li>'
    + '<li>Keep raw and ready-to-eat food separate, and use the correct boards and utensils.</li>'
    + '<li>Keep cold food at 5°C or below and hot food at 60°C or above.</li>'
    + '<li>Follow the 2-hour/4-hour rule for food left out of temperature control, including prepped shots and syrups.</li>'
    + '<li>Label and date all prepped food, and use the oldest first.</li>'
    + '<li>Do not work with food if you have vomiting, diarrhoea or a fever. Tell the person in charge.</li>'
    + '</ul>' },
  { h: 'Allergens', html: '<ul>'
    + '<li>Know which menu items contain common allergens such as nuts, gluten, dairy, egg, soy, sesame, fish and shellfish.</li>'
    + '<li>When an order is marked as an allergy, use clean boards, utensils and gloves, and prepare it separately.</li>'
    + '<li>If you are not sure whether a dish is safe for an allergy, do not guess. Ask the head chef or person in charge.</li>'
    + '<li>If a customer has a serious allergic reaction, call 000 straight away and get the first aider.</li>'
    + '</ul>' }
];

const IND = {
  version: VERSION,
  parts: [
    { id: 'core', title: 'Part 1: Core safety', who: 'Everyone', sections: core },
    { id: 'foh', title: 'Part 2: Front of house', who: 'Front of house', sections: foh },
    { id: 'kitchen', title: 'Part 3: Kitchen', who: 'Kitchen', sections: kitchen }
  ],
  /* which parts each answer shows */
  roles: { foh: ['core', 'foh'], kitchen: ['core', 'kitchen'], both: ['core', 'foh', 'kitchen'] },
  roleNames: { foh: 'Front of house', kitchen: 'Kitchen (back of house)', both: 'Both front of house and kitchen' },
  staffDeclaration: 'I have read and understood the parts of the Bainz safety induction shown above, I have had the chance to ask questions, and I agree to follow it. I have been shown around the venue, including the exits, assembly point, fire extinguishers, fire blanket, first aid kit and chemical storage, and I know who the first aiders are.',
  inductorDeclaration: 'I showed this staff member everything ticked in the walk-around list in person, and went through these parts of the induction with them.',
  /* Walk-around: things the person showing them around must point out IN PERSON.
     Shown in the sign-off; every item for their role must be ticked. ids must never be reused for a different item. */
  walkaround: {
    core: [
      { id: 'exits', t: 'The two exits and the way out: the front door and the back garage door' },
      { id: 'assembly', t: 'Walked out to the assembly point: the footpath in front of the venue, by the painted Bainz sign' },
      { id: 'extinguishers', t: 'All three fire extinguishers: front door, back garage door, and in the kitchen to the left of the stove' },
      { id: 'blanket', t: 'The fire blanket on the kitchen wall above the hand basin, and how to pull both tabs down' },
      { id: 'firstaid', t: 'The first aid kit (kitchen, opposite the tall fridge, under the bench), and who the first aiders are' },
      { id: 'slope', t: 'The slippery concrete slope at the back, on the way to the cool room and bins' },
      { id: 'coolroom', t: 'The cool room, and how to open the door from the inside' },
      { id: 'chemicals', t: 'Where the chemicals are kept, the acid tub at one end of the shelf, the chemical posters and the safety data sheets QR code' },
      { id: 'ppe', t: 'Where the gloves (above the hand basin) and goggles (above the dishwasher) are kept' },
      { id: 'spills', t: 'Where the wet floor signs, dustpan and brush are kept' },
      { id: 'dishwasher', t: 'The dishwasher: sliding the tray out and unloading a few plates at a time' },
      { id: 'report', t: 'How to report an incident, injury or hazard in Connecteam, on their own phone' }
    ],
    foh: [
      { id: 'coffee', t: 'The coffee machine: hot group heads, steam wand and hot water tap' },
      { id: 'grinder', t: 'Grinders: switch off and pull the plug out before cleaning' },
      { id: 'floor', t: 'Carrying hot drinks and plates, the walkways between tables and the outdoor area' },
      { id: 'breakage', t: 'What to do with broken glass and crockery' }
    ],
    kitchen: [
      { id: 'stove', t: 'The stove, ovens and hot surfaces, and where the dry oven cloths are kept' },
      { id: 'gas', t: 'How to turn off the stove and other gas and electrical equipment' },
      { id: 'knives', t: 'Where knives are kept, and safe cutting with guards on equipment' },
      { id: 'food', t: 'Fridges, food storage and labelling, and how allergen orders are handled' }
    ]
  }
};

export default IND;
