//go:build !windows

package main

import "fmt"

func wait(s *server, _ string, _ bool, failed <-chan error) error {
	select {
	case <-s.stop:
		return nil
	case err := <-failed:
		return err
	}
}

func openBrowser(url string) { fmt.Println(url) }
func showError(string)       {}
