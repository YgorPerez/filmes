package main

import (
	"context"
	"errors"
	"net"
	"strings"
	"sync"
	"time"

	"golang.org/x/net/dns/dnsmessage"
)

// NearTV is a TV with Google's remote service on this network.
type NearTV struct{ Name, Host string }

const (
	tvService = "_androidtvremote2._tcp.local."
	// tvAskAgain: a TV that wakes, or a packet the Wi-Fi lost.
	tvAskAgain = 2 * time.Second
)

var mdnsGroup = &net.UDPAddr{IP: net.IPv4(224, 0, 0, 251), Port: 5353}

// errNoNetwork: this computer is on no network a TV could be on.
var errNoNetwork = errors.New("no local network")

// searchTVs asks each network of this computer for its TVs until ctx ends. It
// asks twice, because each firewall lets one answer in: from a port of its own,
// which a TV answers alone (Windows), and from the port of the group, which it
// answers to the group (Linux's ufw).
func searchTVs(ctx context.Context, found func(NearTV)) error {
	networks, err := localNetworks()
	if err != nil {
		return err
	}
	if len(networks) == 0 {
		return errNoNetwork
	}
	var each sync.WaitGroup
	for _, n := range networks {
		alone, err := net.ListenUDP("udp4", &net.UDPAddr{IP: n.ip})
		if err == nil {
			each.Go(func() { searchBy(ctx, alone, mdnsGroup, found) })
		}
		group, groupErr := net.ListenMulticastUDP("udp4", &n.on, mdnsGroup)
		if groupErr == nil {
			each.Go(func() { searchBy(ctx, group, mdnsGroup, found) })
		}
		if err != nil && groupErr != nil {
			logf("tvs: one network not searched: %s", tvErrorKind(err))
		}
	}
	each.Wait()
	return nil
}

type localNetwork struct {
	on net.Interface
	ip net.IP
}

// localNetworks are this computer's that carry multicast.
func localNetworks() ([]localNetwork, error) {
	interfaces, err := net.Interfaces()
	if err != nil {
		return nil, err
	}
	var out []localNetwork
	for _, i := range interfaces {
		if i.Flags&net.FlagRunning == 0 || i.Flags&net.FlagMulticast == 0 || i.Flags&net.FlagLoopback != 0 {
			continue
		}
		addresses, err := i.Addrs()
		if err != nil {
			logf("tvs: one network without its address: %s", tvErrorKind(err))
		}
		for _, a := range addresses {
			if n, ok := a.(*net.IPNet); ok && n.IP.To4() != nil {
				out = append(out, localNetwork{i, n.IP.To4()})
				break
			}
		}
	}
	return out, nil
}

func searchBy(ctx context.Context, conn *net.UDPConn, to *net.UDPAddr, found func(NearTV)) {
	defer context.AfterFunc(ctx, func() { conn.Close() })()
	defer conn.Close()
	question := tvQuestion()
	go func() {
		again := time.NewTicker(tvAskAgain)
		defer again.Stop()
		for {
			// A network that came down says so again on the next turn.
			_, _ = conn.WriteToUDP(question, to)
			select {
			case <-ctx.Done():
				return
			case <-again.C:
			}
		}
	}()
	b := make([]byte, 9000)
	for {
		n, from, err := conn.ReadFromUDP(b)
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			// Windows says here that an earlier packet reached nobody.
			select {
			case <-ctx.Done():
				return
			case <-time.After(100 * time.Millisecond):
			}
			continue
		}
		for _, tv := range tvAnswer(b[:n], from.IP.String()) {
			found(tv)
		}
	}
}

func tvQuestion() []byte {
	m := dnsmessage.Message{Questions: []dnsmessage.Question{{
		Name: dnsmessage.MustNewName(tvService), Type: dnsmessage.TypePTR, Class: dnsmessage.ClassINET,
	}}}
	b, err := m.Pack()
	if err != nil {
		panic(err) // A constant that does not pack.
	}
	return b
}

// tvAnswer reads the TVs of one answer. Each is where the answer came from:
// a packet that names another address would send the setup there.
func tvAnswer(packet []byte, from string) []NearTV {
	var m dnsmessage.Message
	if m.Unpack(packet) != nil || !m.Response {
		return nil
	}
	var out []NearTV
	for _, r := range append(m.Answers, m.Additionals...) {
		p, ok := r.Body.(*dnsmessage.PTRResource)
		if !ok || !strings.EqualFold(r.Header.Name.String(), tvService) {
			continue
		}
		if name, ok := strings.CutSuffix(p.PTR.String(), "."+tvService); ok && name != "" {
			out = append(out, NearTV{Name: name, Host: from})
		}
	}
	return out
}
