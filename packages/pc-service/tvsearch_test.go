package main

import (
	"context"
	"net"
	"testing"
	"time"

	"golang.org/x/net/dns/dnsmessage"
)

func answer(t *testing.T, section func(*dnsmessage.Builder)) []byte {
	t.Helper()
	b := dnsmessage.NewBuilder(nil, dnsmessage.Header{Response: true})
	section(&b)
	packet, err := b.Finish()
	if err != nil {
		t.Fatal(err)
	}
	return packet
}

func records(t *testing.T, name, host string, ip [4]byte) func(*dnsmessage.Builder) {
	service := dnsmessage.MustNewName(tvService)
	instance := dnsmessage.MustNewName(name + "." + tvService)
	target := dnsmessage.MustNewName(host)
	return func(b *dnsmessage.Builder) {
		header := func(n dnsmessage.Name) dnsmessage.ResourceHeader {
			return dnsmessage.ResourceHeader{Name: n, Class: dnsmessage.ClassINET, TTL: 10}
		}
		for _, err := range []error{
			b.StartAnswers(),
			b.PTRResource(header(service), dnsmessage.PTRResource{PTR: instance}),
			b.StartAdditionals(),
			b.SRVResource(header(instance), dnsmessage.SRVResource{Port: 6466, Target: target}),
			b.AResource(header(target), dnsmessage.AResource{A: ip}),
		} {
			if err != nil {
				t.Fatal(err)
			}
		}
	}
}

func TestATVIsFoundByItsAnswer(t *testing.T) {
	tv := tvAnswer(answer(t, records(t, "Sala", "android.local.", [4]byte{192, 0, 2, 7})), "192.0.2.7")
	if len(tv) != 1 || tv[0] != (NearTV{Name: "Sala", Host: "192.0.2.7"}) {
		t.Fatalf("got %v", tv)
	}
}

// A name of another service, a record without its address and noise find
// nothing.
func TestOtherAnswersFindNothing(t *testing.T) {
	printer := answer(t, func(b *dnsmessage.Builder) {
		_ = b.StartAnswers()
		_ = b.PTRResource(dnsmessage.ResourceHeader{Name: dnsmessage.MustNewName("_ipp._tcp.local."), Class: dnsmessage.ClassINET},
			dnsmessage.PTRResource{PTR: dnsmessage.MustNewName("Impressora._ipp._tcp.local.")})
	})
	for _, packet := range [][]byte{printer, {1, 2, 3}, nil} {
		if tv := tvAnswer(packet, "192.0.2.7"); len(tv) != 0 {
			t.Fatalf("got %v", tv)
		}
	}
}

// The address in a TV's answer is whoever answers it: one that names another
// place would send the setup there.
func TestAnAnswerSpeaksOnlyForItself(t *testing.T) {
	packet := answer(t, records(t, "Sala", "android.local.", [4]byte{192, 0, 2, 9}))
	if tv := tvAnswer(packet, "192.0.2.7"); len(tv) != 1 || tv[0].Host != "192.0.2.7" {
		t.Fatalf("got %v", tv)
	}
}

func TestTheSearchAsksAndHears(t *testing.T) {
	responder, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	defer responder.Close()
	reply := answer(t, records(t, "Sala", "android.local.", [4]byte{127, 0, 0, 1}))
	go func() {
		b := make([]byte, 1500)
		for {
			n, from, err := responder.ReadFromUDP(b)
			if err != nil {
				return
			}
			var m dnsmessage.Message
			if m.Unpack(b[:n]) == nil && len(m.Questions) == 1 && m.Questions[0].Name.String() == tvService {
				_, _ = responder.WriteToUDP(reply, from)
			}
		}
	}()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	found := make(chan NearTV, 4)
	conn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	go searchBy(ctx, conn, responder.LocalAddr().(*net.UDPAddr), func(tv NearTV) { found <- tv })
	select {
	case tv := <-found:
		if tv.Name != "Sala" || tv.Host != "127.0.0.1" {
			t.Fatalf("got %v", tv)
		}
	case <-ctx.Done():
		t.Fatal("nothing found")
	}
}
