# Tally write test

The Tally sync in the app is simulated. It shows that the XML has the right shape, not that Tally accepts it. This test is the only way to find out, and it sends nothing by itself: you download each voucher from the app and import it by hand.

**Do this on a test copy only.** Never import into the client's live company. Don't write real party names, GSTINs or bank names into this file or into any message outside this PC.

## Before you start

1. **Use the TallyPrime 30-day trial.** The Educational copy can't do this test.
2. **Restore the client's backup into a new, empty data folder.** Keep a second copy of that folder, so you can start again after a bad import.
3. **Open the test copy** and check the title bar shows the company you expect.
4. **Start the app locally** and sign in to **Real data (local)**, using a fresh book (**Rebuild**).
5. **Arun → Rules & settings → Tally sync → Pause.** The console stays simulated: nothing leaves the browser.

## How each test works

1. Make the document in the app. Each test below says which one.
2. **Arun → Tally sync:** search its number, open it, press **Download XML**.
3. **In Tally: Import → Transactions**, give the file's path, and import. The menu wording can differ between TallyPrime releases.
4. Read Tally's reply: how many vouchers were created, altered, or had errors. If there are errors, Tally's `Tally.imp` log in its program folder has the reason.
5. Write the result in the table at the end, then go on to the next test.

Do them in order, because later tests depend on earlier ones.

## The tests

### Test 1: A sale on account
**Make:** a counter sale to any customer, all on account, with **+ On account** in the payment window.
**Expect:** created 1, errors 0. In the Day Book the voucher has **the same number as the app's invoice** and the same total. If Tally gives it a different number, stop and tell me: every series depends on this.

### Test 2: The same file again
**Make:** nothing. Import the Test 1 file a second time.
**Expect:** no second voucher in the Day Book. Tally should treat it as the same voucher, because of its `REMOTEID`.

### Test 3: A UPI receipt
**Make:** a counter sale paid by UPI, then import the invoice and its receipt, in that order.
**Expect:** created 1 each, errors 0. The money lands on the bank preset under **Names in Tally**, and the receipt is set against that invoice.

### Test 4: A credit note with returned goods, at issue (the biggest assumption)
**Make:** **Credit notes →** a return against the Test 1 invoice, 1 unit. Issue it, but don't inspect it yet.
**Expect:** created 1, errors 0, with the billed quantity on the note and an **actual quantity of 0**. Stock doesn't move yet.
**If Tally refuses it:** the note can't go at issue in this shape. Note the exact error: the design has to change.

### Test 5: The same credit note, after inspection
**Make:** **Manoj →** inspect the return as 1 good, and sign it off. The app queues an alteration. Download that one (the latest job for the note).
**Expect:** altered 1, created 0. Still one voucher in the Day Book, and stock up by 1.

### Test 6: A supplier bill covering both godowns (CTL only)
**Make:** two purchase orders to one supplier, one for each godown, with different items. Receive and inspect both, then enter one bill covering both receiving notes.
**Expect:** created 1, errors 0. The main-godown line is on the main stock item, the World Market line is on its `WM-` item, and each item's stock rises by its own quantity.

### Test 7: The rest, if the above pass
One each, same steps: a supplier payment, a petty cash voucher, Cash to the MD, a Contra, a transfer to World Market (a Stock Journal).
**Expect:** created 1 each, errors 0.

## Not part of this test

**A supplier bill brought in from Tally** involves no import. The app has no receiving note for it, so its goods go into the latest batch, or a new batch with expiry assumed one year out. That's a rule to confirm with accounts.

**Scheme credit notes** aren't covered yet. In CTL's Tally, `SCHEME CREDIT NOTE` is a Journal type, and none is in the samples, so its ledgers are unknown. The app sends every note as `Credit Note` until accounts says how they post.

## Results

| Test | Created | Altered | Errors | Tally's error text, if any | Pass? |
|---|---|---|---|---|---|
| 1 Sale on account | | | | | |
| 2 Same file again | | | | | |
| 3a Invoice | | | | | |
| 3b UPI receipt | | | | | |
| 4 Credit note at issue | | | | | |
| 5 Credit note altered | | | | | |
| 6 Bill across godowns | | | | | |
| 7 The rest | | | | | |
