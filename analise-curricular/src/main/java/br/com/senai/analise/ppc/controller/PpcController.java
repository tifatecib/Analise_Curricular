package br.com.senai.analise.ppc.controller;

import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import br.com.senai.analise.ppc.entity.PpcDisciplina;
import br.com.senai.analise.ppc.entity.PpcMatriz;
import br.com.senai.analise.ppc.repository.PpcMatrizRepository;

@RestController
@RequestMapping("/api/ppcs")
public class PpcController {
    private final PpcMatrizRepository repository;
    public PpcController(PpcMatrizRepository repository) { this.repository = repository; }

    @GetMapping
    @Transactional(readOnly = true)
    public List<PpcResponse> listar() {
        return repository.findAll().stream().map(PpcController::toResponse).toList();
    }

    @PostMapping
    @Transactional
    public ResponseEntity<PpcResponse> salvar(@RequestBody PpcRequest request) {
        if (request == null || request.id() == null || request.id().isBlank() || request.name() == null || request.name().isBlank()
                || request.totalHours() == null || request.totalHours() <= 0 || request.courses() == null || request.courses().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Informe identificador, nome, carga horária e ao menos uma disciplina.");
        }
        PpcMatriz existente = repository.findById(request.id()).orElse(null);
        if (existente != null) {
            return ResponseEntity.ok(toResponse(existente));
        }
        PpcMatriz matriz = new PpcMatriz();
        matriz.setId(request.id());
        matriz.setName(request.name());
        matriz.setTotalHours(request.totalHours());
        matriz.setSubtitle(request.subtitle());
        matriz.clearCourses();
        for (DisciplinaRequest item : request.courses()) {
            if (item.id() == null || item.code() == null || item.period() == null || item.name() == null || item.ch() == null || item.ch() <= 0 || item.syllabus() == null) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Há uma disciplina com dados incompletos ou carga horária inválida.");
            }
            PpcDisciplina course = new PpcDisciplina();
            course.setId(item.id()); course.setCode(item.code()); course.setPeriod(item.period());
            course.setName(item.name()); course.setCh(item.ch()); course.setSyllabus(item.syllabus());
            matriz.addCourse(course);
        }
        PpcMatriz saved = repository.save(matriz);
        return ResponseEntity.status(HttpStatus.CREATED).body(toResponse(saved));
    }

    private static PpcResponse toResponse(PpcMatriz matriz) {
        List<DisciplinaResponse> courses = matriz.getCourses().stream()
            .map(c -> new DisciplinaResponse(c.getId(), c.getCode(), c.getPeriod(), c.getName(), c.getCh(), c.getSyllabus())).toList();
        return new PpcResponse(matriz.getId(), matriz.getName(), matriz.getTotalHours(), matriz.getSubtitle(), courses);
    }

    public record PpcRequest(String id, String name, Integer totalHours, String subtitle, List<DisciplinaRequest> courses) {}
    public record DisciplinaRequest(String id, String code, String period, String name, Integer ch, String syllabus) {}
    public record PpcResponse(String id, String name, Integer totalHours, String subtitle, List<DisciplinaResponse> courses) {}
    public record DisciplinaResponse(String id, String code, String period, String name, Integer ch, String syllabus) {}
}
