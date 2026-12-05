package br.com.senai.analise.controller;
import org.springframework.stereotype.Controller; import org.springframework.web.bind.annotation.GetMapping;
@Controller public class PaginaController { @GetMapping("/") public String inicio(){return "index";} }
