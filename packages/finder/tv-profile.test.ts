import assert from 'node:assert/strict'
import test from 'node:test'
import { profileRules } from './tv-profile.ts'

const DUMP = `=== profile ===
ProfileInfo:
base.apk!classes2.dex [index=0]
	hot methods: 
		void com.a.Card.draw(int, java.lang.String[])[], 
		boolean com.a.Card$Ring.on(android.view.KeyEvent)[{3b:(L2;L1160;)}], 
	startup methods: 
		void com.a.Card.draw(int, java.lang.String[]), 
		void com.a.Card.<init>(), 
	post startup methods: 
		long[][] com.a.Card.times(), 
	classes: 
		com.a.Card
		com.a.Card$Ring
=== reference profile ===
ProfileInfo:
base.apk [index=0]
	hot methods: 
		void com.b.Old.gone()[], 
`

void test("Android 9's dump becomes one rule for each method and class, with its flags", () => {
  assert.deepEqual(profileRules(DUMP), [
    'HLcom/a/Card$Ring;->on(Landroid/view/KeyEvent;)Z',
    'HSLcom/a/Card;->draw(I[Ljava/lang/String;)V',
    'PLcom/a/Card;->times()[[J',
    'SLcom/a/Card;-><init>()V',
    'Lcom/a/Card$Ring;',
    'Lcom/a/Card;',
  ])
})

void test('a line it does not know stops it, and no rule goes missing', () => {
  assert.throws(
    () => profileRules('base.apk [index=0]\n\thot methods: \n\t\twhat is this'),
    /what is this/,
  )
})
