// Original writing structures for the Studio catalog. Placeholders are filled
// from the creator's brief. The slide beats describe a structure, not a post.
type Format = readonly [
  id: string,
  name: string,
  hook: string,
  body: readonly string[],
  callToAction: string
];

export const carouselFormatLibrary = {
  learning: {
    name: 'Learning & education',
    photos: 'Learning materials in use, simple diagrams, or a clear workspace',
    formats: [
      [
        'retrieval-ladder',
        'Retrieval ladder',
        'Try to explain <concept> in three steps',
        [
          'Ask a simple recall question',
          'Add a scenario that needs the idea',
          'Reveal the reasoning and a prompt for practice',
        ],
        'Try the last question without looking back',
      ],
      [
        'counterexample',
        'Find the counterexample',
        'When does <common rule> stop working?',
        [
          'State the rule in plain language',
          'Give a case that seems to fit',
          'Show the one detail that makes it an exception',
        ],
        'Write one more exception to test your understanding',
      ],
      [
        'error-museum',
        'Error museum',
        'Three <subject> errors worth studying',
        [
          'Show a realistic wrong answer',
          'Trace how a learner could get there',
          'Give a cue to catch that error next time',
        ],
        'Save the cue you miss most often',
      ],
      [
        'worked-example',
        'Worked example',
        'Watch <problem> go from blank page to answer',
        [
          'Show the starting facts',
          'Make the first decision and explain it',
          'Check the result in a second way',
        ],
        'Apply the same first step to a new problem',
      ],
      [
        'bridge-analogy',
        'Bridge analogy',
        '<hard idea> makes more sense as <familiar situation>',
        [
          'Set up the familiar situation',
          'Map its parts to the hard idea',
          'Point out where the analogy breaks',
        ],
        'Explain the idea using a different analogy',
      ],
      [
        'diagram-in-words',
        'Diagram in words',
        'Read a <diagram> without getting lost in the labels',
        [
          'Name the starting point',
          'Trace one arrow and explain what changes',
          'Follow the remaining path and name the result',
        ],
        'Pick an arrow and explain it in your own words',
      ],
      [
        'vocabulary-relay',
        'Vocabulary relay',
        'The words you need to understand <topic>',
        [
          'Define the first word using an everyday example',
          'Introduce a related word and show the difference',
          'Use both words in a single new situation',
        ],
        'Make your own example using both terms',
      ],
      [
        'three-reading-levels',
        'Three reading levels',
        'Explain <topic> at three different depths',
        [
          'Give a one-sentence version for a beginner',
          'Add the mechanism for a curious reader',
          'Give an edge case for an experienced reader',
        ],
        'Share the version that helped you most',
      ],
      [
        'study-diagnostic',
        'Study diagnostic',
        'Is <study problem> about recall, practice, or feedback?',
        [
          'Offer one test for each possible cause',
          'Show how the results point to the cause',
          'Give a different next study action for each result',
        ],
        'Pick the test that fits your next study session',
      ],
      [
        'two-source-reading',
        'Two-source reading',
        'Two sources disagree on <question>. Start here.',
        [
          'State what each source actually claims',
          'Compare the evidence and what it can establish',
          'Name the open question that would resolve the disagreement',
        ],
        'Find one source that addresses the open question',
      ],
    ],
  },
  business: {
    name: 'Small business & products',
    photos:
      'Real product details, simple work surfaces, or relevant everyday scenes',
    formats: [
      [
        'customer-day-map',
        'Customer day map',
        'Where does <job> fit in your customer’s day?',
        [
          'Show the moment the job starts',
          'Identify the handoff that causes friction',
          'Show where a focused product intervention fits',
        ],
        'Ask a customer about that exact moment',
      ],
      [
        'choice-matrix',
        'Choice matrix',
        'Pick <option> using three criteria',
        [
          'Define three decision criteria',
          'Show how two options perform differently',
          'Name the constraint that should decide the tie',
        ],
        'Save the criteria before you compare options',
      ],
      [
        'idea-to-pilot',
        'Idea to pilot',
        'How to test <idea> before building the whole thing',
        [
          'State the assumption you can test',
          'Design a small real-world trial',
          'Say which result would stop or expand the pilot',
        ],
        'Write down your pilot result before planning stage two',
      ],
      [
        'one-feature-tour',
        'One-feature tour',
        'A closer look at what <feature> changes',
        [
          'Show the moment the feature matters',
          'Walk through one specific use',
          'Describe a limit or when a simpler path works',
        ],
        'Try it on one real example',
      ],
      [
        'first-session',
        'The first session',
        'What the first <minutes> with <product> can look like',
        [
          'Set up the one thing needed to start',
          'Complete a small useful task',
          'Show the next step after that first success',
        ],
        'Keep this open during your first session',
      ],
      [
        'launch-evidence',
        'Launch evidence',
        'Here is what we learned from releasing <change>',
        [
          'Describe the customer problem in the brief',
          'Show the earliest evidence after release',
          'Separate what is confirmed from what still needs testing',
        ],
        'Share a result you would look for next',
      ],
      [
        'price-ingredients',
        'Price ingredients',
        'What goes into the price of <offering>?',
        [
          'Break the work into visible components',
          'Name what changes the effort between two jobs',
          'Show which assumptions belong in a quote',
        ],
        'Ask which assumption should be on the quote',
      ],
      [
        'handoff-note',
        'Handoff note',
        'What should travel with <deliverable>?',
        [
          'Specify the finished item and who takes it next',
          'Show the one context detail they will need',
          'List what the receiver can do independently',
        ],
        'Add one missing detail to your next handoff',
      ],
      [
        'limited-release',
        'Limited release',
        'Who should try <new offering> first?',
        [
          'Describe the audience with the clearest need',
          'Explain what the early version includes',
          'Set an honest expectation for feedback and follow-up',
        ],
        'Use the fit checklist before signing up',
      ],
      [
        'retro-questions',
        'Three-question retrospective',
        'What should change after <milestone>?',
        [
          'Name one repeatable success',
          'Trace one obstacle to a specific decision',
          'Choose one experiment for the next cycle',
        ],
        'Write down the experiment before the next kickoff',
      ],
    ],
  },
  food: {
    name: 'Food & cooking',
    photos: 'Cooking steps, ingredient close-ups, or shared dishes on a table',
    formats: [
      [
        'pantry-first',
        'Pantry first',
        'What can you make with <three ingredients>?',
        [
          'Name what each ingredient contributes',
          'Choose a base preparation that fits all three',
          'Offer one substitution for the least flexible item',
        ],
        'Check your pantry before making a shopping list',
      ],
      [
        'taste-adjustment',
        'Taste adjustment',
        'If <dish> tastes flat, check these three things',
        [
          'Describe one adjustment and what it changes',
          'Compare it with a contrasting adjustment',
          'Show how to taste again before adding more',
        ],
        'Pick the adjustment that matches your dish',
      ],
      [
        'one-base-three-dishes',
        'One base, three dishes',
        'Start with <base> and finish it three ways',
        [
          'Make one neutral starting preparation',
          'Choose three finishes with different textures',
          'Show which prepared ingredients each version reuses',
        ],
        'Save the version you want to make first',
      ],
      [
        'texture-balance',
        'Texture balance',
        'Build a better <dish> by changing its texture',
        [
          'Name the dominant texture of the base',
          'Pick a contrasting texture and explain its purpose',
          'Show when to add it so it stays distinct',
        ],
        'Try one texture change on your next plate',
      ],
      [
        'cook-clock',
        'Cook by the clock',
        'Work backward from serving time for <meal>',
        [
          'Mark what has to be freshest at the table',
          'Place waiting or resting tasks before it',
          'Show one practical checkpoint for adjusting',
        ],
        'Write your own serving-time checkpoint',
      ],
      [
        'scaling-dinner',
        'Scale a dinner',
        'How does <dish> change when you serve more people?',
        [
          'Identify ingredients that scale directly',
          'Show where pan size or cooking batches matter',
          'Choose the part to finish just before serving',
        ],
        'Count your servings before choosing a pan',
      ],
      [
        'leftover-route',
        'Leftover route',
        'Give leftover <ingredient> a different job tomorrow',
        [
          'Describe the current flavor and texture',
          'Choose a new dish that benefits from both',
          'Add one contrasting ingredient at serving time',
        ],
        'Choose a different role for tomorrow’s leftovers',
      ],
      [
        'sauce-pairing',
        'Sauce pairing',
        'Three sauces for three versions of <base>',
        [
          'Start with one base served the same way',
          'Contrast what each sauce contributes',
          'Provide a pairing cue for each version',
        ],
        'Save the pairing cue you will use again',
      ],
      [
        'fridge-rotation',
        'Fridge rotation',
        'Put your fridge in the order you plan to cook',
        [
          'List ingredients needed in the next meal',
          'Group ingredients by which recipe uses them',
          'Make one visible spot for the next planned use',
        ],
        'Group the ingredients for one meal tonight',
      ],
      [
        'market-pick',
        'Market pick',
        'What makes <ingredient> right for today’s recipe?',
        [
          'Describe the dish’s intended texture',
          'Show two useful signs at the market',
          'Choose one alternative if the ideal item is unavailable',
        ],
        'Save the selection signs for your next shop',
      ],
    ],
  },
  making: {
    name: 'Making & DIY',
    photos: 'Work in progress, tools, measured materials, or finished details',
    formats: [
      [
        'fit-before-finish',
        'Fit before finish',
        'Check the fit of <project> before finishing it',
        [
          'Mark the parts that need to meet',
          'Make one dry assembly and inspect the fit',
          'Name the adjustment to make before the finish',
        ],
        'Make the dry fit before opening the finish',
      ],
      [
        'measure-then-cut',
        'Measure then cut',
        'Which measurements matter most for <project>?',
        [
          'Choose one fixed reference edge',
          'Follow two measurements from that reference',
          'Show the quick cross-check before the cut',
        ],
        'Mark one reference edge on your plan',
      ],
      [
        'material-tradeoffs',
        'Material tradeoffs',
        'Choose material for <project> using the actual job',
        [
          'State what the object must withstand',
          'Compare two materials on one specific tradeoff',
          'Pick a small sample test before buying the full amount',
        ],
        'Test the sample under the conditions of your project',
      ],
      [
        'workbench-zones',
        'Workbench zones',
        'Set up the workbench for one pass through <task>',
        [
          'Put the materials in their order of use',
          'Choose a place for completed pieces',
          'Group the tools around the step that needs them',
        ],
        'Set up one workbench zone before you begin',
      ],
      [
        'reversible-prototype',
        'Reversible prototype',
        'Try a removable version of <idea> first',
        [
          'Identify the part you expect to change',
          'Build a temporary connection at that spot',
          'Show how to test and refine the fit',
        ],
        'Decide what to keep before making it permanent',
      ],
      [
        'cut-order',
        'Cut order',
        'Use less material on <project> with a better cut order',
        [
          'Lay out all the large pieces first',
          'Find a use for the remaining strips',
          'Check the total against the material allowance',
        ],
        'Draw the cut order before taking out your tools',
      ],
      [
        'repeatable-mark',
        'Repeatable mark',
        'Make identical marks on a set of <parts>',
        [
          'Show the measurement that repeats',
          'Make a reference from a spare piece',
          'Check the first and last mark against the original',
        ],
        'Use the same reference for your next batch',
      ],
      [
        'finish-sample',
        'Finish sample board',
        'See how <finishes> look on the actual material',
        [
          'Prepare matching samples',
          'Apply the options under the same conditions',
          'Check the dried samples in the intended room',
        ],
        'Label the finish you choose on the sample',
      ],
      [
        'parts-trace',
        'Parts trace',
        'Lay out the parts of <project> before assembly',
        [
          'Group the pieces by connection point',
          'Show their order from start to finish',
          'Identify one piece that is easy to reverse by mistake',
        ],
        'Take a photo of the layout before assembly',
      ],
      [
        'mockup-transfer',
        'Mockup to final',
        'Move from a rough mockup to <finished piece>',
        [
          'Identify which mockup dimensions you will keep',
          'Show the one adjustment that improved the mockup',
          'Transfer the confirmed dimensions to the final materials',
        ],
        'Keep the final dimension notes with your mockup',
      ],
    ],
  },
  travel: {
    name: 'Travel & local',
    photos:
      'Public routes, transport stops, actual local scenes, or map details',
    formats: [
      [
        'accessible-route-choice',
        'Route access choices',
        'Choose a <place> route that fits your access needs',
        [
          'Describe the surfaces and distances you verified',
          'Show a shorter or step-free option where verified',
          'Point to the current source to check before leaving',
        ],
        'Check the latest route access before your visit',
      ],
      [
        'rainy-day-plan',
        'Rainy-day plan',
        'A <place> day that still works in the rain',
        [
          'Start with a nearby covered stop',
          'Choose a short outdoor connection when weather permits',
          'Offer an indoor alternative if the rain continues',
        ],
        'Save the covered stops for a wet day',
      ],
      [
        'weather-branch',
        'Weather decision tree',
        'Choose one of two <place> plans after checking the weather',
        [
          'Identify the weather condition that changes the plan',
          'Show the first route and its timing',
          'Show the alternative and the point to switch',
        ],
        'Check the forecast before choosing your route',
      ],
      [
        'transit-transfer',
        'Transit transfer',
        'Make the <stop> transfer with time to spare',
        [
          'Show where the first route arrives',
          'Explain how to find the second departure point',
          'Identify the next option if you miss the connection',
        ],
        'Check the latest timetable before leaving',
      ],
      [
        'small-group-route',
        'Small-group route',
        'Plan a <place> visit for people who want different things',
        [
          'Find one stop everyone wants to share',
          'Give the group two independent options',
          'Pick an easy meeting point and time',
        ],
        'Agree on the meeting point before splitting up',
      ],
      [
        'animal-friendly-visit',
        'Visiting with a pet',
        'What to check before taking a pet to <place>',
        [
          'Show where the published rules allow pets',
          'Describe the practical stops for water or breaks',
          'Offer an alternative if a planned stop restricts access',
        ],
        'Check the venue’s current pet rules first',
      ],
      [
        'daylight-window',
        'Daylight window',
        'Fit <activity> into the best daylight hours',
        [
          'Choose the activity that needs the most light',
          'Show when the light changes at the location',
          'Move flexible stops outside that window',
        ],
        'Set your daylight stop before filling the rest of the plan',
      ],
      [
        'walking-route',
        'Walking route',
        'Make a simple walking loop through <neighborhood>',
        [
          'Name a memorable starting point',
          'Show three stops in walking order',
          'Point out a shortcut back to the starting point',
        ],
        'Save the loop before heading out',
      ],
      [
        'travel-buffer',
        'Travel buffer',
        'Add time where <journey> is most likely to slip',
        [
          'Show the transfer with the least flexibility',
          'Add a buffer before that transfer',
          'Name what can move or drop if travel runs late',
        ],
        'Mark the one departure you cannot miss',
      ],
      [
        'photo-light-route',
        'Photo-light route',
        'Plan a photo walk for the light on <subject>',
        [
          'Name the position that gives the intended lighting',
          'Give two stops in the order light reaches them',
          'Offer a shaded alternative for a bright day',
        ],
        'Check the light before starting the walk',
      ],
    ],
  },
  fitness: {
    name: 'Fitness & everyday wellbeing',
    photos:
      'Everyday movement, simple equipment, or low-distraction activity spaces',
    formats: [
      [
        'routine-choose-your-time',
        'Choose your time',
        'How much of <routine> fits today?',
        [
          'Give a short version that fits a busy day',
          'Show what a longer version adds',
          'Provide a cue for choosing without treating the longer one as mandatory',
        ],
        'Choose the version that fits your available time',
      ],
      [
        'one-milepost',
        'One milestone',
        'Pick one marker for progress on <activity>',
        [
          'State what you can measure consistently',
          'Show a realistic way to record that marker',
          'Explain what else could change the measurement',
        ],
        'Log one baseline before comparing again',
      ],
      [
        'closing-routine',
        'Closing routine',
        'Make it easier to finish <session> calmly',
        [
          'Choose a simple last activity',
          'Track how you feel when you stop',
          'Prepare one thing that will make next time easier',
        ],
        'Try one closing step in your next session',
      ],
      [
        'position-cues',
        'Position cues',
        'Give <movement> one cue at a time',
        [
          'Describe the starting position',
          'Show one adjustment during the movement',
          'Name what you can notice without forcing the movement',
        ],
        'Pick one cue to remember next time',
      ],
      [
        'lower-gear',
        'Lower gear',
        'A simpler version of <activity> for a low-energy day',
        [
          'Explain when you might choose a simpler version',
          'Show one way to reduce effort or time',
          'Give a prompt to stop or change plans if it does not feel right',
        ],
        'Keep the simpler option in your plan',
      ],
      [
        'movement-break',
        'Movement break',
        'Make a small break between two blocks of <work>',
        [
          'Pick a natural time to pause',
          'Show a comfortable movement option for the available space',
          'Connect the break to one task you do regularly',
        ],
        'Attach a break to one daily task',
      ],
      [
        'tempo-experiment',
        'Tempo experiment',
        'What changes when you slow part of <movement>?',
        [
          'Show two comfortable speeds for the same movement',
          'Name the difference you can feel or observe',
          'Suggest which version fits each type of practice',
        ],
        'Notice the difference the next time you practice',
      ],
      [
        'plan-b-routine',
        'Plan B routine',
        'What is your backup when <session> is interrupted?',
        [
          'Name the most common disruption',
          'Show one shorter or indoor alternative',
          'Explain what you will keep for the next full session',
        ],
        'Choose the backup before you need it',
      ],
      [
        'equipment-ladder',
        'Equipment ladder',
        'Start <activity> with the gear you already have',
        [
          'Show the simplest version of the activity',
          'Introduce one piece of equipment and its purpose',
          'Explain how you will know whether the upgrade matters',
        ],
        'Try the simple version before buying an upgrade',
      ],
      [
        'outdoor-checkin',
        'Outdoor check-in',
        'Take a minute before heading out for <activity>',
        [
          'Check your planned route and current weather',
          'Pick a convenient point to decide whether to continue',
          'Choose a shorter return option if conditions change',
        ],
        'Save your return option with the route',
      ],
    ],
  },
  careers: {
    name: 'Careers & work',
    photos:
      'Notes, workspaces, project materials, or neutral presentation scenes',
    formats: [
      [
        'evidence-story',
        'Evidence story',
        'Explain your <work achievement> with evidence',
        [
          'State the situation without jargon',
          'Choose one action you can describe clearly',
          'Give an observable result and your part in it',
        ],
        'Write your own example in three sentences',
      ],
      [
        'handover-page',
        'One-page handover',
        'Leave one page for the person taking over <task>',
        [
          'Describe where the work stands',
          'List the next decision and who owns it',
          'Point to the source material needed to decide',
        ],
        'Leave the source link beside the decision',
      ],
      [
        'decision-trail',
        'Decision trail',
        'Make <decision> understandable a month from now',
        [
          'State the decision and the constraint',
          'List one reasonable alternative',
          'Write what could cause the decision to change',
        ],
        'Add a review date to the decision note',
      ],
      [
        'peer-feedback',
        'Peer feedback',
        'Give useful feedback on a <work item>',
        [
          'Describe the behavior or work you observed',
          'Explain its effect in context',
          'Ask one question the person can act on',
        ],
        'Write the observable example before the opinion',
      ],
      [
        'portfolio-context',
        'Portfolio in context',
        'Show the reason behind <portfolio piece>',
        [
          'State the initial brief and audience',
          'Show an early choice and why it changed',
          'Connect the final piece to the original need',
        ],
        'Add an early draft to one case study',
      ],
      [
        'first-day-questions',
        'First-day questions',
        'What to ask on your first day in <role>',
        [
          'Find who owns the decisions you will touch',
          'Ask what a useful first deliverable looks like',
          'Name the resource to check before asking the same question',
        ],
        'Pick the question you will ask first',
      ],
      [
        'meeting-audit',
        'Meeting audit',
        'Does <meeting> need the full time it gets?',
        [
          'State the decision or outcome it produces',
          'Identify which input can arrive earlier in writing',
          'Propose a shorter version and a way to test it',
        ],
        'Test the shorter agenda once',
      ],
      [
        'growth-map',
        'Skill growth map',
        'Build a small practice plan for <career skill>',
        [
          'Name a situation that needs the skill',
          'Pick a repeatable work task for practice',
          'Choose the feedback that will tell you what improved',
        ],
        'Schedule one practice opportunity',
      ],
      [
        'draft-review',
        'Draft review sequence',
        'Review <work draft> in three passes',
        [
          'Check whether it answers the original request',
          'Find the one part that needs supporting detail',
          'Proofread wording only after structure is settled',
        ],
        'Use the first pass before editing sentences',
      ],
      [
        'delegation-brief',
        'Delegation brief',
        'Hand over <assignment> with a clear finish line',
        [
          'Describe the output and why it matters',
          'State decisions the owner can make alone',
          'Set one check-in tied to a specific milestone',
        ],
        'Include the milestone in your next handoff',
      ],
    ],
  },
  home: {
    name: 'Home & lifestyle',
    photos:
      'Real rooms, everyday objects, household supplies, or simple layouts',
    formats: [
      [
        'seasonal-bin',
        'Seasonal bin',
        'Make <season’s> items easy to find next year',
        [
          'Group objects by where they are used',
          'Identify what should stay accessible year-round',
          'Label the staged contents for next season',
        ],
        'Label one seasonal box today',
      ],
      [
        'guest-flow',
        'Guest flow',
        'Walk through <room> as a guest would',
        [
          'Show where someone arrives and puts their things',
          'Find the spot where movement gets interrupted',
          'Make one adjustment and walk the route again',
        ],
        'Try the route before the next visit',
      ],
      [
        'laundry-zones',
        'Laundry zones',
        'Make sorting laundry simpler in <space>',
        [
          'Name the spots where clothes collect',
          'Place the sorting points where you actually use them',
          'Show the shortest path from sorting to washing',
        ],
        'Move one basket closer to the real starting point',
      ],
      [
        'paint-light-test',
        'Paint light test',
        'Check <paint color> at two times of day',
        [
          'Sample the color on two relevant surfaces',
          'Compare the samples under different light',
          'Choose the room location where the color works',
        ],
        'Look again in the evening before deciding',
      ],
      [
        'three-box-review',
        'Three-box review',
        'Review <area> item by item using three boxes',
        [
          'Keep out items you use in this area',
          'Set aside items that belong somewhere else',
          'Decide what is leaving and where it will go',
        ],
        'Finish one box before moving to another area',
      ],
      [
        'quiet-corner',
        'Quiet corner',
        'Set up a practical corner for <quiet activity>',
        [
          'Choose a seat and light for the way you use it',
          'Set out only the things the activity needs',
          'Show a simple reset that puts the corner back in order',
        ],
        'Use the corner once before adding more',
      ],
      [
        'chore-map',
        'Household task map',
        'Put <repeated task> where it naturally fits',
        [
          'Show what already happens right before the task',
          'Move the supplies closer to that starting point',
          'Choose a simple end check that shows it is done',
        ],
        'Move one supply to its point of use',
      ],
      [
        'kitchen-use-path',
        'Kitchen use path',
        'Arrange <kitchen zone> in the order you use it',
        [
          'Follow one recipe from start to finish',
          'Mark the reaches and steps you repeat most',
          'Move one object so the repeated step is easier',
        ],
        'Cook once after the change before moving anything else',
      ],
      [
        'small-repair-list',
        'Small repair list',
        'Turn a room walk into a manageable repair list',
        [
          'Record one issue at a time as you find it',
          'Sort work by supplies, effort, or professional help',
          'Pick the first task that has everything available',
        ],
        'Choose the first task with materials already at home',
      ],
      [
        'space-fit-test',
        'Space fit test',
        'Try the layout of <room> with a floor plan',
        [
          'Mark fixed features before placing furniture',
          'Sketch the path someone walks most often',
          'Allow enough space to open doors and use storage',
        ],
        'Test the walking path before moving large furniture',
      ],
    ],
  },
} as const satisfies Record<
  string,
  { name: string; photos: string; formats: readonly Format[] }
>;

export type LibraryCarouselBlueprint =
  (typeof carouselFormatLibrary)[keyof typeof carouselFormatLibrary]['formats'][number][0];
