import type { Article, Dictionary } from './data'

type Example = [id: string, title: string, category: string, level: Article['level'], summary: string, body: string]
const stories: Example[] = [
  ['quiet-city', 'The Quiet Architecture of Cities', '城市', '中级', '从隐秘的阶梯到街角的石凳，重新发现城市里为停留留出的位置。', `On a narrow street behind the train station, a staircase climbs between two buildings and disappears into a garden. There is no gate, no sign, and almost nothing to suggest that anyone is expected to turn there. Yet every weekday at noon somebody does. A courier takes off her helmet. Two cooks share a cigarette in silence. A man unpacks his lunch on the third step, where the sun reaches first.

The garden was not designed as a destination. It is what remained when the surrounding buildings were planned separately. The staircase once led to a doorway that no longer exists. Nobody has found a name for this little space, but the people who use it have worked out an architecture of their own. The sunny step is for lunch. The upper wall, wide enough for an elbow, is for phone calls. After rain, an old crate is turned over and used as a seat.

We tend to judge public places by the number of people they attract. A busy square is called successful. An empty bench is treated as a failure. But a small refuge may matter precisely because it is rarely full. Someone who has been speaking to customers all morning may need ten minutes without meeting another person's eyes. A child walking home may need a place to wait while the rain slows. These are difficult experiences to count, and easy ones to design away.

Even the most modest seat makes a suggestion about who belongs. A low wall lets friends sit together, facing each other or the street. A bench divided by metal arms tells each person how much room to occupy. A shop ledge can be warm in winter, but a sign asking people to move along can take away that warmth in a different sense. Nothing about a seat is entirely neutral.

None of this means that every unused corner should be left alone. A narrow entrance can be inaccessible to a wheelchair. A hidden garden can feel unsafe at dusk. The task is to notice which qualities make a thing worth keeping and to repair what prevents more people from enjoying it. A handrail and a light can accomplish more than a complete redesign.

One afternoon the courier came back with a small bag of soil. She loosened the ground by the lowest step and left three cuttings there. A week later someone had added a jar for watering. Neither person made an announcement. The city moved past on the other side of the buildings, unaware that a little piece of it had become easier to inhabit.`],
  ['slow-morning', 'A Morning Without a Clock', '生活', '初级', '把手机留在房间里，看看一个早晨会怎样展开。', `Last Sunday I left my phone on the kitchen table and went out before breakfast. I did not know the time. The sky was pale and the air was cool. Across the road, a woman was sweeping the steps of a small shop.

I usually walk past the shop on my way to work. I had never seen it closed before. On Sundays the owner opens late. She told me this without looking up from her broom. Then she asked if I wanted to sit down.

I sat on a wooden chair beside the door. We watched a dog try to carry a stick that was wider than the path. It turned its head, tried again, and finally made it through. The woman laughed. I laughed too.

Soon the owner went inside and brought out two cups of tea. We talked about the rain, her new plants, and a bus that used to stop on our street. When she went back to her work, I walked home slowly.

My phone was still on the table. I picked it up and saw that I had been outside for less than an hour. I had expected the morning to feel longer without a clock. Instead, it felt like a morning I could remember.`],
  ['tide-pools', 'The Small Worlds Between Tides', '自然', '中级', '沿着潮水退去后的岩岸，观察暂时与海隔开的生命。', `At low tide the shore looks wider than it has any right to be. A flat shelf of rock stretches out below the path, broken into shallow pools. Each pool is a brief experiment: cut off from the sea, it must keep its inhabitants alive until the water returns.

Some pools are the size of a dinner plate. They warm quickly on a sunny day and lose water to the air. The salt that was dissolved in the missing water remains. An animal that tolerates the temperature may still find the salt difficult. A deep pool changes more slowly, and a crack in the rock can shade a small pocket of water even at noon.

A shore crab seems to have a different plan. When footsteps approach, it takes three sideways steps and vanishes beneath a ledge. Wait long enough and a claw appears. Wait a little longer and the crab comes all the way out, picking at the stone with movements so precise they look rehearsed.

On a quiet day it is tempting to lift a stone for a better view. But the underside of that stone is a shelter. Turning it over exposes the animals below to sun and waves, and they may not be able to return to the cool surface they need. The best way to explore is to watch from above and leave things where they are.

Before the tide turns, the distance to the path seems small. Then the incoming water finds the lowest grooves first. It slides behind rocks that still look dry and joins pools that were separate minutes before. What looked like a collection of independent worlds becomes a single shore again.

The next morning the process will begin with slightly different conditions. Clouds may hold back the heat. A wave may leave more water in one basin. A crab may pick a new shelter. The shore is familiar, but the timing and the details belong to that particular day.`],
  ['last-train', 'The Last Train Home', '文化', '初级', '末班车上，一名画画的孩子和一位下班的乘客共享一段安静时光。', `When Maya got on the last train, there were only five people in her car. She chose a seat near the door. She had worked a long shift and wanted to close her eyes.

Across the aisle sat a child with a notebook. The child drew the empty seats, the lights, and the round windows in the doors. The train shook whenever it went around a corner, but the pencil kept moving.

At the next stop a man got up to leave. The child looked up, tore a page from the notebook, and handed it to him. It was a picture of his hat. He turned it around and smiled. Then he stepped out onto the platform.

Two stops later the child gave Maya a drawing. In the picture she was sitting very straight, with her bag on her knees. She looked more awake than she felt.

Maya put the drawing in her coat pocket. When she reached her street, most of the windows were dark. At home she placed the drawing beside the front door, where she would see it on her way to work the next morning.`],
  ['night-sky', 'What the Night Sky Keeps', '科学', '高级', '把旧照片与新数据叠在一起，寻找肉眼星空背后缓慢发生的变化。', `The observatory's oldest photographs were made on glass plates, which were carried upstairs in wooden boxes and installed by touch. The astronomer responsible for a night's exposure had to sit through changes in the temperature and correct the instrument's position by hand. A minute of inattention could stretch a round star into a small, misleading streak.

Many of the plates have survived, although their silvered surfaces have acquired scratches, fingerprints, and feathery stains. They lack the sensitivity of contemporary instruments, yet their age is precisely what makes them valuable. The interval between two pictures of the same patch of sky can reveal a change that neither image, examined in isolation, contains enough information to establish.

To compare the images, researchers first distinguish the movement of the telescope from the movement of what it recorded. A plate might have shifted as it dried. A lens may have distorted distances near its edge. The position of a star whose movement is being measured can only be interpreted in relation to many other marks, each of which is itself an imperfect observation.

The contrast between eras is particularly interesting because each generation of instruments conceals its own assumptions. The nineteenth-century observer chose which areas were worth photographing. A modern survey, though more systematic, sets thresholds below which it treats small variations as noise. It can seem that the new catalogue includes everything that the old one did, but an object near a threshold can be conspicuous on one and absent from the other.

Digital preservation requires more than scanning the emulsion. A note on the paper envelope can supply the exposure time, the observer's initials, or the date on which a plate was developed. A smudge without a note might be read as an astronomical event. A note without a plate cannot be checked. Preserving the connection between both objects makes the archive usable for questions the original astronomer could not have anticipated.

This also changes the judgment of what counts as an unsuccessful observation. Consider a plate exposed on a night when thin clouds passed through the frame. The person who made it might reasonably have shelved it as a failure. A century later, however, a researcher may need merely to confirm that a bright point was present at a certain location. The image is defective for one purpose and quite adequate for another.

The archive is therefore less like a storehouse of answers than a collection of observations whose uses keep changing. Its oldest plates record a sky whose light travelled for decades before reaching the telescope. Their imperfections record something much nearer: the particular choices and physical limits of the people who stayed awake long enough to see it.`],
]

export const examples: Article[] = stories.map(([id, title, category, level, summary, body], cover) => ({
  id, title, category, level, summary, original: true, cover, paragraphs: body.split('\n\n'), created: 0,
}))

type Entry = [word: string, ipa: string, pos: string, definition: string, chinese: string]
const entries: Entry[] = [
  ['staircase', '/ˈsteə.keɪs/', 'noun', 'A set of stairs connecting two levels.', '楼梯'],
  ['courier', '/ˈkʊr.i.ər/', 'noun', 'A person who carries and delivers messages or parcels.', '递送员'],
  ['refuge', '/ˈref.juːdʒ/', 'noun', 'A place where someone can rest or be protected from difficulty or danger.', '庇护处'],
  ['ledge', '/ledʒ/', 'noun', 'A narrow shelf or surface that sticks out from a wall or rock.', '凸出的窄台'],
  ['inhabit', '/ɪnˈhæb.ɪt/', 'verb', 'To live in or occupy a place.', '居住于'],
  ['narrow', '/ˈnær.əʊ/', 'adjective', 'Having a small distance from one side to the other.', '狭窄的'],
  ['broom', '/bruːm/', 'noun', 'A tool with a long handle and stiff fibres for sweeping.', '扫帚'],
  ['tide', '/taɪd/', 'noun', 'The regular rise and fall of the level of the sea.', '潮汐'],
  ['dissolved', '/dɪˈzɒlvd/', 'verb', 'Mixed into a liquid so that the original solid is no longer distinct.', '溶解了'],
  ['aisle', '/aɪl/', 'noun', 'A passage between rows of seats or shelves.', '过道'],
  ['streak', '/striːk/', 'noun', 'A long narrow mark that differs in colour from its surroundings.', '条痕'],
  ['emulsion', '/ɪˈmʌl.ʃən/', 'noun', 'The light-sensitive coating on photographic film, paper or glass.', '感光乳剂'],
  ['conspicuous', '/kənˈspɪk.ju.əs/', 'adjective', 'Easy to notice because it stands out.', '显眼的'],
]

export const offlineDictionary = new Map<string, Dictionary>(entries.map(([word, ipa, pos, definition, chinese]) => [
  word, { word, ipa, definitions: [{ pos, definition, translations: [chinese] }], offline: true },
]))
